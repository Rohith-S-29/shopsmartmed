let me, settings;
const cart = new Map(); // product id -> { product, qty }
let results = [];
let clientRef = newRef();

function newRef() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

const ui = {};
const isLoose = (p) => me.loose_units.includes(p.unit);
const gstOn = () => settings.gst_on && ui.gst.checked;
const cartItems = () => [...cart.values()].map(({ product, qty }) => ({ price: product.final_price, qty, gst_rate: product.gst_rate }));
const totals = () => Money.calcBill(cartItems(), gstOn(), settings.prices_include_gst);
const showLocation = (p) => settings.location_on && p.location;

async function search() {
  const q = ui.q.value.trim();
  if (!q) { ui.results.replaceChildren(); results = []; return; }
  const data = await api('GET', '/products?q=' + encodeURIComponent(q));
  if (q !== ui.q.value.trim()) return; // an older, slower answer
  results = data.products;
  renderResults();
}

function renderResults() {
  ui.results.replaceChildren(...(results.length ? results.map((p) => el('li', {}, button([
    el('span', {}, el('b', {}, p.name),
      showLocation(p) && tag(p.location),
      p.expired && tag('EXPIRED', 'bad'),
      p.prescription && settings.prescription_on && tag('Rx', 'warn'),
      el('br'), el('span', { class: 'muted' },
        [settings.generic_on && p.generic_name, p.batch && `Batch ${p.batch}`, `${p.stock} ${p.unit} in stock`].filter(Boolean).join(' · '))),
    el('span', {}, rupees(p.final_price)),
  ], () => add(p)))) : [el('li', { class: 'muted' }, 'No product found.')]));
}

// Enter key or barcode scanner: add straight away when the barcode matches exactly one item.
const enter = run(async () => {
  const q = ui.q.value.trim();
  await search();
  const exact = results.filter((p) => p.barcode && p.barcode === q);
  if (exact.length === 1) add(exact[0]);
});

function add(p) {
  const have = cart.get(p.id) ? cart.get(p.id).qty : 0;
  const step = isLoose(p) && p.stock - have < 1 ? Math.round((p.stock - have) * 1000) / 1000 : 1;
  if (step <= 0 || have + step > p.stock) return toast(`${p.name}: only ${p.stock} ${p.unit} in stock`, true);
  if (p.expired) {
    if (me.shop.store_type === 'medical') return toast(`${p.name} has expired and cannot be sold`, true);
    toast(`Warning: ${p.name} has expired`, true);
  }
  cart.set(p.id, { product: p, qty: Math.round((have + step) * 1000) / 1000 });
  ui.q.value = '';
  ui.results.replaceChildren();
  results = [];
  renderCart();
  if (settings.barcode_first) ui.q.focus();
}

function renderCart() {
  const calc = totals();
  const rows = [...cart.values()].map(({ product: p, qty }, i) => [
    el('span', {}, p.name, showLocation(p) && tag(p.location), p.expired && tag('EXPIRED', 'bad')),
    el('input', {
      class: 'qty', type: 'number', 'aria-label': `Quantity of ${p.name}`, value: qty,
      min: isLoose(p) ? '0.001' : '1', step: isLoose(p) ? '0.001' : '1', inputmode: isLoose(p) ? 'decimal' : 'numeric',
      onchange: (e) => {
        const n = Number(e.target.value);
        if (!(n > 0) || n > p.stock || (!isLoose(p) && !Number.isInteger(n))) {
          toast(`Enter a quantity up to ${p.stock} ${p.unit}`, true);
        } else cart.get(p.id).qty = Math.round(n * 1000) / 1000;
        renderCart();
      },
    }),
    p.unit,
    rupees(p.final_price),
    rupees(calc.lines[i].total),
    button('Remove', () => { cart.delete(p.id); renderCart(); }, 'danger'),
  ]);
  ui.cart.replaceChildren(table(['Item', 'Qty', 'Unit', ['Price', 'num'], ['Amount', 'num'], ''], rows, 'Cart is empty.'));
  ui.total.textContent = rupees(calc.total);
  ui.gstLine.textContent = gstOn() ? `Includes GST ${rupees(calc.gst)}` : '';
  ui.rxRow.hidden = !(settings.prescription_on && [...cart.values()].some((c) => c.product.prescription));
  syncPayments();
}

const round2 = (n) => Math.round(n * 100) / 100;

// Fill the amounts for the chosen payment method.
function syncPayments() {
  const total = totals().total;
  const mode = ui.mode.value;
  for (const key of ['cash', 'upi', 'credit']) {
    if (!ui[key]) continue;
    ui[key].readOnly = mode !== 'split';
    if (mode !== 'split') ui[key].value = mode === key ? total.toFixed(2) : '';
  }
  checkPayments();
}

function checkPayments() {
  const total = totals().total;
  const paid = ['cash', 'upi', 'credit'].reduce((s, k) => s + Money.paise(ui[k] ? ui[k].value || 0 : 0), 0);
  const diff = Money.paise(total) - paid;
  ui.balance.textContent = !cart.size || diff === 0 ? '' : diff > 0 ? `${rupees(diff / 100)} still to be paid` : `${rupees(-diff / 100)} too much`;
  const upi = Number(ui.upi.value || 0);
  ui.upiBox.hidden = !(upi > 0);
  if (ui.qrAmount !== upi) {
    ui.qrAmount = upi;
    ui.received.checked = false;
    ui.qr.replaceChildren();
    if (upi > 0) showQr(upi);
  }
  const needsPhone = ui.credit && Number(ui.credit.value || 0) > 0;
  ui.phoneNote.textContent = needsPhone ? 'Phone number is required for credit.' : '';
}

let qrTimer;
function showQr(amount) {
  clearTimeout(qrTimer);
  qrTimer = setTimeout(async () => {
    try {
      const { qr } = await api('GET', `/bills/upi-qr?amount=${round2(amount)}`);
      if (ui.qrAmount === amount) {
        ui.qr.replaceChildren(el('img', { class: 'qr', src: qr, alt: 'UPI QR code' }),
          el('p', { class: 'muted' }, `Scan to pay ${rupees(amount)}`));
      }
    } catch (e) { ui.qr.replaceChildren(el('p', { class: 'muted' }, e.message)); }
  }, 300);
}

async function lookupCustomer() {
  ui.limit.textContent = '';
  const phone = ui.phone.value.replace(/\D/g, '').slice(-10);
  if (phone.length !== 10) return;
  const { customer, default_limit } = await api('GET', '/customers/lookup?phone=' + phone);
  if (customer) {
    ui.name.value = customer.name;
    ui.limit.textContent = `Owes ${rupees(customer.due)} · Credit limit ${rupees(customer.credit_limit)} · Available ${rupees(Math.max(0, customer.credit_limit - customer.due))}`;
  } else if (settings.credit_on) ui.limit.textContent = `New customer. Credit limit will be ${rupees(default_limit)}.`;
}

async function save(extra = {}) {
  if (!cart.size) return toast('The cart is empty', true);
  const body = {
    client_ref: clientRef,
    items: [...cart.values()].map((c) => ({ product_id: c.product.id, qty: c.qty })),
    gst: ui.gst.checked,
    payments: { cash: ui.cash.value, upi: ui.upi.value, credit: ui.credit ? ui.credit.value : 0 },
    upi_received: ui.received.checked,
    customer: { name: ui.name.value, phone: ui.phone.value },
    counter: ui.counter ? ui.counter.value : 1,
    prescription_checked: ui.rx.checked,
    ...extra,
  };
  ui.save.disabled = true;
  try {
    const bill = await api('POST', '/bills', body);
    location.href = `/i/${bill.token}`;
  } catch (e) {
    const flag = { expired: 'confirm_expired', over_limit: 'confirm_over_limit' }[e.code];
    if (flag && confirm(`${e.message}\n\nContinue anyway?`)) return save({ ...extra, [flag]: true });
    toast(e.message, true);
  } finally {
    ui.save.disabled = false;
  }
}

async function recent() {
  const { bills } = await api('GET', '/bills');
  ui.recent.replaceChildren(table(['Bill', 'When', 'Customer', ['Total', 'num']],
    bills.map((b) => [el('a', { class: 'btn alt', href: `/i/${b.token}` }, `#${b.bill_no}`), dateTime(b.created_at), b.customer || '-', rupees(b.total)]),
    'No bills yet.'));
}

run(async () => {
  me = await loadMe();
  settings = me.shop.settings;
  let timer;
  ui.q = input('q', {
    type: 'search', autocomplete: 'off', enterkeyhint: 'search', maxlength: 80,
    placeholder: settings.barcode_first ? 'Scan barcode or type name' : settings.generic_on ? 'Name, salt or barcode' : 'Name or barcode',
    oninput: () => { clearTimeout(timer); timer = setTimeout(run(search), 250); },
  });
  ui.results = el('ul', { class: 'results' });
  ui.cart = el('div');
  ui.total = el('div', { class: 'total' });
  ui.gstLine = el('div', { class: 'muted' });
  ui.gst = el('input', { type: 'checkbox', checked: settings.gst_on, onchange: renderCart });
  const modes = [['cash', 'Cash'], ['upi', 'UPI'], settings.credit_on && ['credit', 'Credit (udhaar)'], ['split', 'Split']].filter(Boolean);
  ui.mode = select('mode', modes, 'cash', { onchange: syncPayments });
  const money = () => input('', { type: 'number', min: 0, step: '0.01', inputmode: 'decimal', oninput: checkPayments });
  ui.cash = money();
  ui.upi = money();
  ui.credit = settings.credit_on ? money() : null;
  ui.balance = el('p', { class: 'muted' });
  ui.qr = el('div');
  ui.received = el('input', { type: 'checkbox' });
  ui.upiBox = el('div', { hidden: true }, ui.qr, el('label', { class: 'check' }, ui.received, 'UPI payment received'));
  ui.phone = input('phone', { type: 'tel', inputmode: 'numeric', maxlength: 15, onchange: run(lookupCustomer) });
  ui.name = input('cname', { maxlength: 80 });
  ui.limit = el('p', { class: 'muted' });
  ui.phoneNote = el('p', { class: 'muted' });
  ui.rx = el('input', { type: 'checkbox' });
  ui.rxRow = el('label', { class: 'check', hidden: true }, ui.rx, 'I have checked the prescription');
  if (settings.counters > 1) {
    const saved = Number(localStorage.getItem('counter')) || 1;
    ui.counter = select('counter', Array.from({ length: settings.counters }, (_, i) => [i + 1, `Counter ${i + 1}`]),
      Math.min(saved, settings.counters), { onchange: (e) => localStorage.setItem('counter', e.target.value) });
  }
  ui.save = button('Save bill', run(() => save()));
  ui.recent = el('div');

  $('#main').append(
    el('h1', {}, 'New bill'),
    el('div', { class: 'two' },
      el('div', {},
        card('Find item',
          el('form', { onsubmit: enter }, field('Search', ui.q),
            el('div', { class: 'actions' }, button('Search', null, '', 'submit'))),
          ui.results),
        card('Cart', ui.cart, ui.gstLine, ui.total)),
      card('Payment',
        ui.counter && field('Counter', ui.counter),
        settings.gst_on && el('label', { class: 'check' }, ui.gst, 'GST bill'),
        ui.rxRow,
        el('div', { class: 'grid' }, field('Customer phone', ui.phone), field('Customer name', ui.name)),
        ui.limit, ui.phoneNote,
        field('Payment method', ui.mode),
        el('div', { class: 'grid' }, field('Cash ₹', ui.cash), field('UPI ₹', ui.upi), ui.credit && field('Credit ₹', ui.credit)),
        ui.balance, ui.upiBox,
        el('div', { class: 'actions' }, ui.save))),
    card('Recent bills', ui.recent));
  renderCart();
  if (settings.barcode_first) ui.q.focus();
  await recent();
})();
