// Customer invoice, reachable only with the secret token in the link.
// It selects named columns only: no cost price, no shelf location.
const router = require('express').Router();
const limit = require('../lib/limit');
const db = require('../lib/db');
const v = require('../lib/validate');

router.use(limit({ windowMs: 15 * 60 * 1000, limit: 300 }));

router.get('/invoice/:token', async (req, res) => {
  const token = req.params.token;
  const bill = /^[a-f0-9]{32}$/.test(token) && await db.one(
    `SELECT b.id, b.bill_no, b.created_at, b.counter, b.gst_applied, b.subtotal, b.gst_amount, b.total,
            b.paid_cash, b.paid_upi, b.paid_credit, c.name AS customer, c.phone AS customer_phone,
            s.name AS shop_name, s.address, s.phone AS shop_phone, s.gstin, s.store_type
       FROM bills b JOIN shops s ON s.id=b.shop_id
       LEFT JOIN customers c ON c.id=b.customer_id AND c.shop_id=b.shop_id
      WHERE b.token=$1`, [token]);
  if (!bill) throw new v.HttpError(404, 'Invoice not found');
  const items = await db.many(
    `SELECT name, unit, batch, expiry, qty, price, gst_rate, gst_amount, total
       FROM bill_items WHERE bill_id=$1 ORDER BY id`, [bill.id]);
  delete bill.id;
  res.json({ bill, items });
});

module.exports = router;
