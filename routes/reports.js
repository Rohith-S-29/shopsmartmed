// Dashboard and exports. Every route here is for the owner only.
const router = require('express').Router();
const db = require('../lib/db');
const v = require('../lib/validate');
const { sendCsv } = require('../lib/csv');
const { requireOwner } = require('../middleware/auth');

router.use(requireOwner);

const LOCAL = `(b.created_at AT TIME ZONE 'Asia/Kolkata')`;
const TODAY = `(now() AT TIME ZONE 'Asia/Kolkata')::date`;

router.get('/dashboard', async (req, res) => {
  const days = v.num(req.query.days, 'Days', { min: 1, max: 30, decimals: 0, def: 1 });
  const shopId = req.user.shop_id;
  const range = `b.shop_id=$1 AND ${LOCAL}::date > ${TODAY} - $2::int`;
  const [totals, profit, credit, low, daily, top] = await Promise.all([
    db.one(`SELECT coalesce(sum(total),0) AS sales, count(*)::int AS bills, coalesce(sum(paid_cash),0) AS cash,
                   coalesce(sum(paid_upi),0) AS upi, coalesce(sum(paid_credit),0) AS credit
              FROM bills b WHERE ${range}`, [shopId, days]),
    db.one(`SELECT coalesce(sum(i.total - i.gst_amount - round(i.cost_price * i.qty, 2)),0) AS profit
              FROM bill_items i JOIN bills b ON b.id=i.bill_id WHERE ${range}`, [shopId, days]),
    db.one(`SELECT (SELECT coalesce(sum(paid_credit),0) FROM bills WHERE shop_id=$1)
                 - (SELECT coalesce(sum(amount),0) FROM credit_payments WHERE shop_id=$1) AS owed`, [shopId]),
    db.many(`SELECT name, stock, unit, low_stock, location, (count(*) OVER ())::int AS matches FROM products
              WHERE shop_id=$1 AND active AND stock <= low_stock ORDER BY stock LIMIT 20`, [shopId]),
    db.many(`SELECT to_char(d, 'YYYY-MM-DD') AS day, coalesce(sum(b.total),0) AS sales
               FROM generate_series(${TODAY} - ($2::int - 1), ${TODAY}, interval '1 day') d
               LEFT JOIN bills b ON b.shop_id=$1 AND ${LOCAL}::date = d::date
              GROUP BY d ORDER BY d`, [shopId, Math.max(days, 7)]),
    db.many(`SELECT i.name, i.unit, sum(i.qty) AS qty, sum(i.total) AS sales
               FROM bill_items i JOIN bills b ON b.id=i.bill_id WHERE ${range}
              GROUP BY i.name, i.unit ORDER BY sales DESC LIMIT 10`, [shopId, days]),
  ]);
  res.json({ ...totals, profit: profit.profit, credit_owed: credit.owed, low_stock: low,
    low_stock_count: low[0] ? low[0].matches : 0, daily, top });
});

router.get('/export/bills.csv', async (req, res) => {
  const rows = await db.many(
    `SELECT b.bill_no, to_char(${LOCAL}, 'YYYY-MM-DD HH24:MI') AS date, c.name AS customer, c.phone,
            b.counter, b.subtotal, b.gst_amount, b.total, b.paid_cash, b.paid_upi, b.paid_credit
       FROM bills b LEFT JOIN customers c ON c.id=b.customer_id
      WHERE b.shop_id=$1 ORDER BY b.bill_no`, [req.user.shop_id]);
  sendCsv(res, 'bills.csv', ['bill_no', 'date', 'customer', 'phone', 'counter', 'subtotal', 'gst_amount',
    'total', 'paid_cash', 'paid_upi', 'paid_credit'], rows);
});

router.get('/export/items.csv', async (req, res) => {
  const rows = await db.many(
    `SELECT b.bill_no, to_char(${LOCAL}, 'YYYY-MM-DD') AS date, i.name, i.batch, i.qty, i.unit, i.price,
            i.gst_rate, i.gst_amount, i.total, i.cost_price
       FROM bill_items i JOIN bills b ON b.id=i.bill_id WHERE i.shop_id=$1 ORDER BY b.bill_no, i.id`,
    [req.user.shop_id]);
  sendCsv(res, 'bill-items.csv', ['bill_no', 'date', 'name', 'batch', 'qty', 'unit', 'price', 'gst_rate',
    'gst_amount', 'total', 'cost_price'], rows);
});

router.get('/export/customers.csv', async (req, res) => {
  const rows = await db.many(
    `SELECT c.name, c.phone, c.credit_limit,
            (SELECT coalesce(sum(paid_credit),0) FROM bills WHERE shop_id=$1 AND customer_id=c.id)
          - (SELECT coalesce(sum(amount),0) FROM credit_payments WHERE shop_id=$1 AND customer_id=c.id) AS due
       FROM customers c WHERE c.shop_id=$1 ORDER BY lower(c.name)`, [req.user.shop_id]);
  sendCsv(res, 'customers.csv', ['name', 'phone', 'credit_limit', 'due'], rows);
});

// Full backup of this shop. Passwords are never included.
router.get('/backup.json', async (req, res) => {
  const shopId = req.user.shop_id;
  const backup = { exported_at: new Date().toISOString() };
  backup.shop = await db.one('SELECT * FROM shops WHERE id=$1', [shopId]);
  backup.users = await db.many(
    'SELECT id, name, username, role, active, created_at FROM users WHERE shop_id=$1 ORDER BY id', [shopId]);
  // Table names come from this fixed list, never from the request.
  for (const table of ['products', 'customers', 'bills', 'bill_items', 'credit_payments', 'donations', 'feedback']) {
    backup[table] = await db.many(`SELECT * FROM ${table} WHERE shop_id=$1 ORDER BY id`, [shopId]);
  }
  res.setHeader('Content-Disposition', 'attachment; filename="shopsmart-backup.json"');
  res.json(backup);
});

module.exports = router;
