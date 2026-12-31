const router = require('express').Router();
const db = require('../lib/db');
const v = require('../lib/validate');
const { settingsOf } = require('../lib/store');
const { paise } = require('../public/js/money');
const { requireLogin, requireOwner } = require('../middleware/auth');

router.use(requireLogin);

// Each customer with the amount they currently owe.
const LIST = `
  SELECT c.id, c.name, c.phone, c.credit_limit,
         coalesce(b.credit,0) - coalesce(p.paid,0) AS due
    FROM customers c
    LEFT JOIN (SELECT customer_id, sum(paid_credit) AS credit FROM bills WHERE shop_id=$1 GROUP BY 1) b
           ON b.customer_id = c.id
    LEFT JOIN (SELECT customer_id, sum(amount) AS paid FROM credit_payments WHERE shop_id=$1 GROUP BY 1) p
           ON p.customer_id = c.id
   WHERE c.shop_id=$1`;

router.get('/', async (req, res) => {
  res.json({ customers: await db.many(`${LIST} ORDER BY due DESC, lower(c.name)`, [req.user.shop_id]) });
});

router.get('/lookup', async (req, res) => {
  const phone = v.phone(req.query.phone);
  const row = await db.one(`${LIST} AND c.phone=$2`, [req.user.shop_id, phone]);
  res.json({ customer: row || null, default_limit: settingsOf(req.user.shop).default_credit_limit });
});

router.post('/', async (req, res) => {
  const name = v.str(req.body.name, 'Name', { min: 1, max: 80 });
  const phone = v.phone(req.body.phone);
  const def = settingsOf(req.user.shop).default_credit_limit;
  // Only the owner can choose a different credit limit.
  const limit = req.user.role === 'owner' ? v.num(req.body.credit_limit, 'Credit limit', { def }) : def;
  try {
    await db.query('INSERT INTO customers (shop_id, name, phone, credit_limit) VALUES ($1,$2,$3,$4)',
      [req.user.shop_id, name, phone, limit]);
  } catch (err) {
    if (err.code === '23505') throw new v.HttpError(409, 'A customer with this phone already exists');
    throw err;
  }
  res.status(201).json({ ok: true });
});

router.put('/:id', requireOwner, async (req, res) => {
  const r = await db.query('UPDATE customers SET name=$1, credit_limit=$2 WHERE id=$3 AND shop_id=$4',
    [v.str(req.body.name, 'Name', { min: 1, max: 80 }), v.num(req.body.credit_limit, 'Credit limit'),
      v.id(req.params.id), req.user.shop_id]);
  if (!r.rowCount) throw new v.HttpError(404, 'Customer not found');
  res.json({ ok: true });
});

router.get('/:id/ledger', async (req, res) => {
  const cid = v.id(req.params.id);
  const customer = await db.one(`${LIST} AND c.id=$2`, [req.user.shop_id, cid]);
  if (!customer) throw new v.HttpError(404, 'Customer not found');
  const entries = await db.many(
    `SELECT 'bill' AS type, bill_no, token, paid_credit AS amount, '' AS note, created_at
       FROM bills WHERE shop_id=$1 AND customer_id=$2 AND paid_credit > 0
     UNION ALL
     SELECT 'payment', NULL, NULL, amount, upper(method) || CASE WHEN note <> '' THEN ' - ' || note ELSE '' END, created_at
       FROM credit_payments WHERE shop_id=$1 AND customer_id=$2
     ORDER BY created_at`, [req.user.shop_id, cid]);
  res.json({ customer, entries });
});

router.post('/:id/payments', async (req, res) => {
  const cid = v.id(req.params.id);
  const amount = v.num(req.body.amount, 'Amount', { min: 0.01 });
  const method = req.body.method === 'upi' ? 'upi' : 'cash';
  const note = v.str(req.body.note, 'Note', { max: 200 });
  await db.tx(async (c) => {
    const found = await c.query('SELECT id FROM customers WHERE id=$1 AND shop_id=$2 FOR UPDATE',
      [cid, req.user.shop_id]);
    if (!found.rowCount) throw new v.HttpError(404, 'Customer not found');
    const due = (await c.query(`${LIST} AND c.id=$2`, [req.user.shop_id, cid])).rows[0].due;
    if (paise(amount) > paise(due)) v.bad(`Customer owes only ₹${due.toFixed(2)}`);
    await c.query(
      'INSERT INTO credit_payments (shop_id, customer_id, user_id, amount, method, note) VALUES ($1,$2,$3,$4,$5,$6)',
      [req.user.shop_id, cid, req.user.id, amount, method, note]);
  });
  res.status(201).json({ ok: true });
});

module.exports = router;
