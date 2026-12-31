const router = require('express').Router();
const db = require('../lib/db');
const v = require('../lib/validate');
const { parseCsv, sendCsv } = require('../lib/csv');
const { ALL_UNITS, LOOSE_UNITS, settingsOf } = require('../lib/store');
const { unitPrice } = require('../public/js/money');
const { requireLogin, requireOwner } = require('../middleware/auth');

const TODAY = `(now() AT TIME ZONE 'Asia/Kolkata')::date`;
const CSV_HEADERS = ['name', 'generic_name', 'barcode', 'unit', 'cost_price', 'price', 'gst_rate',
  'stock', 'low_stock', 'batch', 'expiry', 'category', 'location', 'prescription'];
const FIELDS = CSV_HEADERS;

// Check one product (from the form or from a CSV row).
function readProduct(b, settings) {
  const unit = v.str(b.unit, 'Unit', { min: 1, max: 10 }).toLowerCase();
  if (!ALL_UNITS.includes(unit)) v.bad(`Unit must be one of: ${ALL_UNITS.join(', ')}`);
  const decimals = LOOSE_UNITS.includes(unit) ? 3 : 0;
  const p = {
    name: v.str(b.name, 'Name', { min: 1, max: 120 }),
    generic_name: v.str(b.generic_name, 'Salt / generic name', { max: 160 }),
    barcode: v.str(b.barcode, 'Barcode', { max: 40 }),
    unit,
    cost_price: v.num(b.cost_price, 'Cost price', { def: 0 }),
    price: v.num(b.price, 'Selling price'),
    gst_rate: v.num(b.gst_rate, 'GST %', { max: 100, def: 0 }),
    stock: v.num(b.stock, 'Stock', { decimals, def: 0 }),
    low_stock: v.num(b.low_stock, 'Low-stock level', { decimals, def: 0 }),
    batch: v.str(b.batch, 'Batch', { max: 40 }),
    expiry: v.date(b.expiry, 'Expiry'),
    category: v.str(b.category, 'Category', { max: 60 }),
    location: v.str(b.location, 'Location', { max: 60 }),
    prescription: b.prescription === true || /^(yes|true|1)$/i.test(String(b.prescription || '').trim()),
  };
  if (settings.batch_required && !p.batch) v.bad('Batch is required for this shop');
  if (settings.expiry_required && !p.expiry) v.bad('Expiry date is required for this shop');
  return p;
}

// What each role is allowed to see.
function view(p, role) {
  const out = { ...p, final_price: unitPrice(p.price, p.discount_pct) };
  delete out.shop_id;
  if (role !== 'owner') delete out.cost_price;
  return out;
}

async function save(client, shopId, p, productId) {
  const values = FIELDS.map((f) => p[f]);
  if (productId) {
    const set = FIELDS.map((f, i) => `${f}=$${i + 3}`).join(', ');
    return (await client.query(
      `UPDATE products SET ${set} WHERE id=$1 AND shop_id=$2 AND active RETURNING *`,
      [productId, shopId, ...values])).rows[0];
  }
  return (await client.query(
    `INSERT INTO products (shop_id, ${FIELDS.join(', ')})
     VALUES ($1, ${FIELDS.map((_, i) => `$${i + 2}`).join(', ')}) RETURNING *`,
    [shopId, ...values])).rows[0];
}

const duplicate = (err) => (err.code === '23505'
  ? new v.HttpError(409, 'A product with this barcode and batch already exists') : err);

router.use(requireLogin);

// List and search by name, barcode, salt, category or location.
router.get('/', async (req, res) => {
  const q = v.str(req.query.q, 'Search', { max: 80 });
  const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
  const params = [req.user.shop_id];
  let where = 'shop_id=$1 AND active';
  if (q) {
    params.push(like, q);
    where += ` AND (name ILIKE $2 OR generic_name ILIKE $2 OR barcode = $3
                    OR category ILIKE $2 OR location ILIKE $2)`;
  }
  if (req.query.filter === 'low') where += ' AND stock <= low_stock';
  if (req.query.filter === 'expiry') {
    params.push(settingsOf(req.user.shop).near_expiry_days);
    where += ` AND expiry IS NOT NULL AND expiry <= ${TODAY} + $${params.length}::int`;
  }
  const order = q ? '(barcode = $3) DESC, lower(name), expiry NULLS LAST' : 'lower(name), expiry NULLS LAST';
  const rows = await db.many(
    `SELECT *, (expiry < ${TODAY}) AS expired, (stock <= low_stock) AS low
       FROM products WHERE ${where} ORDER BY ${order} LIMIT ${q ? 50 : 1000}`, params);
  res.json({ products: rows.map((p) => view(p, req.user.role)) });
});

router.get('/alerts', async (req, res) => {
  const days = settingsOf(req.user.shop).near_expiry_days;
  const row = await db.one(
    `SELECT count(*) FILTER (WHERE stock <= low_stock)::int AS low,
            count(*) FILTER (WHERE stock > 0 AND expiry >= ${TODAY} AND expiry <= ${TODAY} + $2::int)::int AS near_expiry,
            count(*) FILTER (WHERE stock > 0 AND expiry < ${TODAY})::int AS expired
       FROM products WHERE shop_id=$1 AND active`, [req.user.shop_id, days]);
  res.json(row);
});

router.get('/template.csv', requireOwner, (req, res) => {
  const medical = req.user.shop.store_type === 'medical';
  sendCsv(res, 'products-template.csv', CSV_HEADERS, [{
    name: medical ? 'Sample Paracetamol 500' : 'Sample Toor Dal',
    generic_name: medical ? 'Paracetamol' : '', barcode: '8900000000001',
    unit: medical ? 'strip' : 'kg', cost_price: 18, price: 25, gst_rate: medical ? 5 : 0,
    stock: 100, low_stock: 10, batch: 'B001', expiry: '2028-06-30',
    category: medical ? 'Tablets' : 'Pulses', location: 'Rack B-3', prescription: 'no',
  }]);
});

router.get('/export.csv', requireOwner, async (req, res) => {
  const rows = await db.many(
    'SELECT * FROM products WHERE shop_id=$1 AND active ORDER BY lower(name)', [req.user.shop_id]);
  sendCsv(res, 'products.csv', CSV_HEADERS,
    rows.map((p) => ({ ...p, prescription: p.prescription ? 'yes' : 'no' })));
});

// Import is all-or-nothing: if any row is wrong, nothing is saved.
router.post('/import', requireOwner, async (req, res) => {
  if (typeof req.body.csv !== 'string') v.bad('Choose a CSV file');
  const [head, ...rows] = parseCsv(req.body.csv);
  if (!head || !rows.length) v.bad('The file has no product rows');
  if (rows.length > 1000) v.bad('Import at most 1000 rows at a time');
  const headers = head.map((h) => h.trim().toLowerCase());
  for (const needed of ['name', 'unit', 'price']) {
    if (!headers.includes(needed)) v.bad(`Missing column: ${needed}`);
  }
  const settings = settingsOf(req.user.shop);
  const shopId = req.user.shop_id;
  const errors = [];
  let added = 0, updated = 0;

  await db.tx(async (c) => {
    for (const [i, row] of rows.entries()) {
      const obj = {};
      headers.forEach((h, j) => { obj[h] = (row[j] || '').trim().replace(/^'(?=[=+\-@])/, ''); });
      // Spreadsheet programs often rewrite dates as DD-MM-YYYY.
      const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(obj.expiry || '');
      if (dmy) obj.expiry = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
      try {
        if (/^\d(\.\d+)?E\+\d+$/i.test(obj.barcode || '')) {
          v.bad('Barcode was turned into a number like 8.9E+12. Format that column as text.');
        }
        // Match an existing item by barcode+batch, or by name+batch without a barcode.
        const batch = headers.includes('batch') ? obj.batch : null;
        const match = (await c.query(
          `SELECT * FROM products WHERE shop_id=$1 AND active AND ($3::text IS NULL OR batch=$3)
              AND CASE WHEN $2 <> '' THEN barcode=$2 ELSE lower(name)=lower($4) AND barcode='' END`,
          [shopId, obj.barcode || '', batch, obj.name || ''])).rows;
        if (match.length > 1) v.bad('Several products match. Add the batch column.');
        // Columns that are not in the file keep their present values.
        const data = readProduct({ ...match[0], ...obj }, settings);
        if (errors.length) continue; // already failing: just keep checking rows
        await save(c, shopId, data, match[0] && match[0].id);
        if (match[0]) updated++; else added++;
      } catch (e) {
        if (e.status === 400) { errors.push(`Row ${i + 2}: ${e.message}`); continue; }
        const err = duplicate(e);
        if (err.status) err.message = `Row ${i + 2}: ${err.message}`;
        throw err;
      }
    }
    // Throwing rolls the whole import back.
    if (errors.length) {
      const err = new v.HttpError(400, 'Nothing was imported');
      err.details = errors.slice(0, 20);
      throw err;
    }
  });
  res.json({ added, updated });
});

router.post('/', requireOwner, async (req, res) => {
  const data = readProduct(req.body, settingsOf(req.user.shop));
  try {
    const row = await save(db.pool, req.user.shop_id, data);
    res.status(201).json({ product: view(row, req.user.role) });
  } catch (err) { throw duplicate(err); }
});

router.put('/:id', requireOwner, async (req, res) => {
  const data = readProduct(req.body, settingsOf(req.user.shop));
  let row;
  try { row = await save(db.pool, req.user.shop_id, data, v.id(req.params.id)); }
  catch (err) { throw duplicate(err); }
  if (!row) throw new v.HttpError(404, 'Product not found');
  res.json({ product: view(row, req.user.role) });
});

router.delete('/:id', requireOwner, async (req, res) => {
  const r = await db.query('UPDATE products SET active=FALSE WHERE id=$1 AND shop_id=$2 AND active',
    [v.id(req.params.id), req.user.shop_id]);
  if (!r.rowCount) throw new v.HttpError(404, 'Product not found');
  res.json({ ok: true });
});

// ---- Near-expiry rescue ----
router.get('/rescue/history', requireOwner, async (req, res) => {
  res.json({ history: await db.many(
    `SELECT kind, product_name, qty, discount_pct, recipient, expiry, created_at
       FROM donations WHERE shop_id=$1 ORDER BY id DESC LIMIT 200`, [req.user.shop_id]) });
});

router.post('/:id/discount', requireOwner, async (req, res) => {
  const pct = v.num(req.body.discount_pct, 'Discount %', { max: 90 });
  await db.tx(async (c) => {
    const p = (await c.query(
      'UPDATE products SET discount_pct=$1 WHERE id=$2 AND shop_id=$3 AND active RETURNING *',
      [pct, v.id(req.params.id), req.user.shop_id])).rows[0];
    if (!p) throw new v.HttpError(404, 'Product not found');
    await c.query(
      `INSERT INTO donations (shop_id, product_id, product_name, kind, discount_pct, expiry, user_id)
       VALUES ($1,$2,$3,'discount',$4,$5,$6)`,
      [req.user.shop_id, p.id, p.name, pct, p.expiry, req.user.id]);
  });
  res.json({ ok: true });
});

router.post('/:id/donate', requireOwner, async (req, res) => {
  const recipient = v.str(req.body.recipient, 'Donated to', { min: 2, max: 120 });
  await db.tx(async (c) => {
    const p = (await c.query(
      `SELECT *, (expiry < ${TODAY}) AS expired FROM products
        WHERE id=$1 AND shop_id=$2 AND active FOR UPDATE`,
      [v.id(req.params.id), req.user.shop_id])).rows[0];
    if (!p) throw new v.HttpError(404, 'Product not found');
    if (p.expired) v.bad('This item has already expired and must not be donated');
    const qty = v.num(req.body.qty, 'Quantity',
      { min: 0.001, decimals: LOOSE_UNITS.includes(p.unit) ? 3 : 0 });
    if (qty > p.stock) v.bad(`Only ${p.stock} ${p.unit} in stock`);
    await c.query('UPDATE products SET stock = stock - $1 WHERE id=$2 AND shop_id=$3', [qty, p.id, req.user.shop_id]);
    await c.query(
      `INSERT INTO donations (shop_id, product_id, product_name, kind, qty, recipient, expiry, user_id)
       VALUES ($1,$2,$3,'donation',$4,$5,$6,$7)`,
      [req.user.shop_id, p.id, p.name, qty, recipient, p.expiry, req.user.id]);
  });
  res.json({ ok: true });
});

module.exports = router;
