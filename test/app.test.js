// End-to-end API tests. They create test shops, so they only run on a LOCAL database.
// Usage: npm run db:setup && npm test
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('child_process');
const path = require('path');
require('dotenv').config({ quiet: true });

const host = new URL(process.env.DATABASE_URL || 'postgres://unset').hostname;
if (!['localhost', '127.0.0.1'].includes(host)) {
  console.error('Tests refuse to run: DATABASE_URL is not a local database.');
  process.exit(1);
}

const PORT = 3199;
const BASE = `http://localhost:${PORT}`;
const run = Date.now().toString(36);
let server;

test.before(async () => {
  server = spawn('node', ['server.js'], {
    cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, NODE_ENV: 'development' }, stdio: 'inherit',
  });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${BASE}/healthz`)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Server did not start');
});
test.after(() => server.kill());

// A tiny "browser" that keeps its own cookie.
function client() {
  let cookie = '';
  const ip = `10.${Math.random() * 250 | 0}.${Math.random() * 250 | 0}.${Math.random() * 250 | 0}`;
  return async (method, url, body, headers = {}) => {
    const res = await fetch(BASE + url, {
      method, redirect: 'manual',
      headers: { 'X-Requested-With': 'shopsmart', 'Content-Type': 'application/json', 'X-Forwarded-For': ip, cookie, ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, headers: res.headers, data: type.includes('json') ? await res.json() : await res.text() };
  };
}

const ref = () => `ref-${run}-${Math.random().toString(36).slice(2, 10)}`;
const bill = (items, payments, extra = {}) => ({ client_ref: ref(), items, payments, ...extra });

const owner = client(), cashier = client(), other = client(), anon = client();
let dolo, rx, expired, firstToken, customerId;

const product = (extra) => ({
  name: 'Dolo 650', generic_name: 'Paracetamol', barcode: '111', unit: 'strip', cost_price: 20, price: 31.5,
  gst_rate: 5, stock: 50, low_stock: 5, batch: 'B1', expiry: '2029-01-31', category: 'Tablets', location: 'Rack B-3', ...extra,
});

test('register creates a shop with store-type defaults', async () => {
  const r = await owner('POST', '/api/auth/register', {
    shop_name: 'Test Medicals', store_type: 'medical', name: 'Owner', username: `own_${run}`, password: 'password-123',
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const me = (await owner('GET', '/api/auth/me')).data;
  assert.equal(me.shop.settings.batch_required, true);
  assert.equal(me.shop.settings.credit_on, false);
});

test('protected pages and APIs need a login', async () => {
  assert.equal((await anon('GET', '/api/products')).status, 401);
  assert.equal((await anon('GET', '/dashboard')).headers.get('location'), '/login');
});

test('changes without the site header or from another origin are blocked', async () => {
  assert.equal((await owner('POST', '/api/products', product(), { 'X-Requested-With': '' })).status, 403);
  assert.equal((await owner('POST', '/api/products', product(), { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await owner('GET', '/api/products')).headers.get('access-control-allow-origin'), null);
});

test('add products, validation and search', async () => {
  assert.equal((await owner('POST', '/api/products', product({ batch: '' }))).status, 400);
  assert.equal((await owner('POST', '/api/products', product({ price: -1 }))).status, 400);
  assert.equal((await owner('POST', '/api/products', product({ expiry: '2029-02-31' }))).status, 400);
  dolo = (await owner('POST', '/api/products', product())).data.product;
  assert.equal((await owner('POST', '/api/products', product())).status, 409);
  rx = (await owner('POST', '/api/products', product({ name: 'Azee', barcode: '222', prescription: true }))).data.product;
  expired = (await owner('POST', '/api/products', product({ name: 'Old Syrup', barcode: '333', expiry: '2020-01-01' }))).data.product;
  for (const q of ['dolo', 'paracet', '111', 'rack b-3']) {
    const found = (await owner('GET', `/api/products?q=${encodeURIComponent(q)}`)).data.products;
    assert.ok(found.some((p) => p.id === dolo.id), `search ${q}`);
  }
  assert.equal((await owner('GET', '/api/products?q=%25')).data.products.length, 0);
});

test('CSV template, import (add, update, all-or-nothing) and export', async () => {
  const template = (await owner('GET', '/api/products/template.csv')).data;
  assert.match(template, /name,generic_name,barcode.*location/);
  let r = await owner('POST', '/api/products/import', { csv: template });
  assert.deepEqual(r.data, { added: 1, updated: 0 });

  const head = 'name,unit,price,barcode,batch,expiry,location\n';
  r = await owner('POST', '/api/products/import', { csv: `${head}"Crocin, Advance",strip,25,444,C1,31-12-2028,"Rack C-1"\nDolo 650,strip,31.5,111,B1,2029-01-31,Rack B-3\n` });
  assert.deepEqual(r.data, { added: 1, updated: 1 });
  const kept = (await owner('GET', '/api/products?q=111')).data.products[0];
  assert.equal(kept.stock, 50, 'columns missing from the file are kept');
  assert.equal(kept.cost_price, 20);

  r = await owner('POST', '/api/products/import', { csv: `${head}Good,strip,10,555,G1,2029-01-01,\nBad,strip,abc,666,G2,2029-01-01,\n` });
  assert.equal(r.status, 400);
  assert.match(r.data.details[0], /Row 3/);
  assert.equal((await owner('GET', '/api/products?q=555')).data.products.length, 0);

  const csv = (await owner('GET', '/api/products/export.csv')).data;
  assert.match(csv, /"Crocin, Advance"/);
  assert.match(csv, /Rack C-1/);
});

test('billing: split payment must be exact, stock drops, invoice is safe', async () => {
  await owner('PUT', '/api/settings/features', { credit_on: true, default_credit_limit: 100 });
  await owner('PUT', '/api/settings/shop', { name: 'Test Medicals', upi_id: 'test@upi', phone: '9876543210' });
  const items = [{ product_id: dolo.id, qty: 4 }]; // 126.00
  const customer = { name: 'Ravi', phone: '+91 98765 43210' };
  const fail = async (payments, extra, match) => {
    const r = await owner('POST', '/api/bills', bill(items, payments, extra));
    assert.ok(r.status >= 400, JSON.stringify(r.data));
    assert.match(r.data.error, match);
  };
  await fail({ cash: 125 }, {}, /add up/);
  await fail({ upi: 126 }, {}, /UPI payment received/);
  await fail({ credit: 126 }, {}, /phone/);

  const body = bill(items, { cash: 26, upi: 50, credit: 50 }, { customer, upi_received: true });
  const r = await owner('POST', '/api/bills', body);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  firstToken = r.data.token;
  const again = await owner('POST', '/api/bills', body);
  assert.equal(again.data.token, firstToken, 'a retry does not create a second bill');
  assert.equal((await owner('GET', '/api/products?q=111')).data.products[0].stock, 46);

  const inv = await anon('GET', `/api/public/invoice/${firstToken}`);
  assert.equal(inv.status, 200);
  assert.equal(inv.data.bill.total, 126);
  assert.equal(inv.data.bill.gst_amount, 6);
  const text = JSON.stringify(inv.data);
  assert.doesNotMatch(text, /cost|location|Rack/);
  assert.equal((await anon('GET', `/api/public/invoice/${'0'.repeat(32)}`)).status, 404);
  assert.match((await owner('GET', '/api/bills/upi-qr?amount=50')).data.qr, /^data:image\/png/);
});

test('billing: oversell, expired, prescription and credit limit', async () => {
  let r = await owner('POST', '/api/bills', bill([{ product_id: dolo.id, qty: 47 }], { cash: 1 }));
  assert.equal(r.data.code, 'stock');
  r = await owner('POST', '/api/bills', bill([{ product_id: dolo.id, qty: 30 }, { product_id: dolo.id, qty: 30 }], { cash: 1 }));
  assert.equal(r.data.code, 'stock', 'duplicate lines are added together');
  r = await owner('POST', '/api/bills', bill([{ product_id: expired.id, qty: 1 }], { cash: 31.5 }));
  assert.match(r.data.error, /cannot be sold/);
  r = await owner('POST', '/api/bills', bill([{ product_id: rx.id, qty: 1 }], { cash: 31.5 }));
  assert.match(r.data.error, /prescription/);

  const items = [{ product_id: dolo.id, qty: 3 }]; // 94.50, with 50 already due (limit 100)
  const extra = { customer: { phone: '9876543210' } };
  r = await owner('POST', '/api/bills', bill(items, { credit: 94.5 }, extra));
  assert.equal(r.data.code, 'over_limit');
  r = await owner('POST', '/api/bills', bill(items, { credit: 94.5 }, { ...extra, confirm_over_limit: true }));
  assert.equal(r.status, 201);
});

test('two counters cannot sell the same last item', async () => {
  const p = (await owner('POST', '/api/products', product({ name: 'Last one', barcode: '777', stock: 1 }))).data.product;
  const results = await Promise.all([1, 2, 3].map(() =>
    owner('POST', '/api/bills', bill([{ product_id: p.id, qty: 1 }], { cash: 31.5 }))));
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409]);
});

test('credit ledger and payments', async () => {
  const list = (await owner('GET', '/api/customers')).data.customers;
  assert.equal(list[0].due, 144.5);
  customerId = list[0].id;
  assert.equal((await owner('POST', `/api/customers/${customerId}/payments`, { amount: 500 })).status, 400);
  assert.equal((await owner('POST', `/api/customers/${customerId}/payments`, { amount: 44.5, method: 'upi' })).status, 201);
  const ledger = (await owner('GET', `/api/customers/${customerId}/ledger`)).data;
  assert.equal(ledger.customer.due, 100);
  assert.equal(ledger.entries.length, 3);
});

test('near-expiry rescue: discount and donation', async () => {
  const soon = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const p = (await owner('POST', '/api/products', product({ name: 'Soon', barcode: '888', expiry: soon, price: 100 }))).data.product;
  assert.equal((await owner('POST', `/api/products/${p.id}/discount`, { discount_pct: 20 })).status, 200);
  assert.equal((await owner('GET', '/api/products?q=888')).data.products[0].final_price, 80);
  assert.equal((await owner('POST', `/api/products/${p.id}/donate`, { qty: 5, recipient: 'Care Home' })).status, 200);
  assert.equal((await owner('POST', `/api/products/${expired.id}/donate`, { qty: 1, recipient: 'Care Home' })).status, 400);
  assert.equal((await owner('GET', '/api/products/rescue/history')).data.history.length, 2);
});

test('dashboard, exports and backup', async () => {
  for (const days of [1, 7, 30]) {
    const d = (await owner('GET', `/api/reports/dashboard?days=${days}`)).data;
    assert.equal(d.bills, 3);
    assert.equal(d.sales, 252); // 126 + 94.50 + 31.50
    assert.equal(d.profit, 80); // taxable 240 - cost 160
    assert.equal(d.cash + d.upi + d.credit, 252);
    assert.equal(d.credit_owed, 100);
    assert.ok(d.daily.length >= 7);
  }
  for (const f of ['bills', 'items', 'customers']) {
    assert.equal((await owner('GET', `/api/reports/export/${f}.csv`)).status, 200, f);
  }
  const backup = (await owner('GET', '/api/reports/backup.json')).data;
  assert.equal(backup.bills.length, 3);
  assert.doesNotMatch(JSON.stringify(backup), /password|\$2b\$/);
});

test('cashier restrictions', async () => {
  const login = { username: `cash_${run}`, password: 'cashier-pass-1' };
  assert.equal((await owner('POST', '/api/settings/cashiers', { name: 'Cash', ...login })).status, 201);
  assert.equal((await cashier('POST', '/api/auth/login', login)).status, 200);
  const list = (await cashier('GET', '/api/products')).data.products;
  assert.ok(list.length && list.every((p) => !('cost_price' in p)));
  for (const [method, url] of [['GET', '/api/reports/dashboard'], ['GET', '/api/reports/backup.json'],
    ['GET', '/api/reports/export/items.csv'], ['GET', '/api/products/export.csv'], ['POST', '/api/products'],
    ['POST', '/api/products/import'], ['PUT', '/api/settings/shop'], ['GET', '/api/settings/cashiers'],
    ['GET', '/api/products/rescue/history'], ['PUT', `/api/customers/${customerId}`]]) {
    assert.equal((await cashier(method, url, method === 'GET' ? undefined : {})).status, 403, url);
  }
  assert.equal((await cashier('GET', '/settings')).headers.get('location'), '/billing');
  assert.equal((await cashier('POST', '/api/bills', bill([{ product_id: dolo.id, qty: 1 }], { cash: 31.5 }))).status, 201);

  const id = (await owner('GET', '/api/settings/cashiers')).data.cashiers[0].id;
  await owner('PUT', `/api/settings/cashiers/${id}`, { active: false });
  assert.equal((await cashier('GET', '/api/products')).status, 401);
});

test('one shop can never reach another shop\'s data', async () => {
  await other('POST', '/api/auth/register', {
    shop_name: 'Other Store', store_type: 'grocery', name: 'Other', username: `oth_${run}`, password: 'password-123',
  });
  assert.equal((await other('GET', '/api/products')).data.products.length, 0);
  assert.equal((await other('PUT', `/api/products/${dolo.id}`, { name: 'x', unit: 'pcs', price: 1 })).status, 404);
  assert.equal((await other('DELETE', `/api/products/${dolo.id}`)).status, 404);
  assert.equal((await other('GET', `/api/customers/${customerId}/ledger`)).status, 404);
  assert.equal((await other('POST', `/api/customers/${customerId}/payments`, { amount: 1 })).status, 404);
  assert.equal((await other('POST', '/api/bills', bill([{ product_id: dolo.id, qty: 1 }], { cash: 31.5 }))).status, 400);
});

test('grocery loose quantities, expired confirmation; feedback; logout; login limit', async () => {
  const rice = (await other('POST', '/api/products', { name: 'Rice', unit: 'kg', price: 60, stock: 10.5 })).data.product;
  assert.equal((await other('POST', '/api/bills', bill([{ product_id: rice.id, qty: 1.25 }], { cash: 75 }))).status, 201);
  const old = (await other('POST', '/api/products', { name: 'Old Biscuit', unit: 'pcs', price: 10, stock: 5, expiry: '2020-01-01' })).data.product;
  let r = await other('POST', '/api/bills', bill([{ product_id: old.id, qty: 1 }], { cash: 10 }));
  assert.equal(r.data.code, 'expired');
  r = await other('POST', '/api/bills', bill([{ product_id: old.id, qty: 1 }], { cash: 10 }, { confirm_expired: true }));
  assert.equal(r.status, 201);
  assert.equal((await other('POST', '/api/settings/feedback', { message: 'Works well' })).status, 201);
  await other('POST', '/api/auth/logout');
  assert.equal((await other('GET', '/api/auth/me')).status, 401);

  const attacker = client();
  const statuses = [];
  for (let i = 0; i < 11; i++) {
    statuses.push((await attacker('POST', '/api/auth/login', { username: `own_${run}`, password: 'wrong-pass' })).status);
  }
  assert.equal(statuses[0], 401);
  assert.equal(statuses[10], 429);
});
