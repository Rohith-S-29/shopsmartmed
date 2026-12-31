const router = require('express').Router();
const crypto = require('crypto');
const QRCode = require('qrcode');
const db = require('../lib/db');
const v = require('../lib/validate');
const { LOOSE_UNITS, settingsOf } = require('../lib/store');
const { paise, unitPrice, calcBill } = require('../public/js/money');
const { requireLogin } = require('../middleware/auth');

router.use(requireLogin);

// UPI QR code for the amount to be paid by UPI.
router.get('/upi-qr', async (req, res) => {
  const amount = v.num(req.query.amount, 'Amount', { min: 0.01 });
  const { upi_id, name } = req.user.shop;
  if (!upi_id) v.bad('Add your UPI ID in Settings to show a QR code');
  const link = `upi://pay?pa=${encodeURIComponent(upi_id)}&pn=${encodeURIComponent(name)}`
    + `&am=${amount.toFixed(2)}&cu=INR`;
  res.json({ link, qr: await QRCode.toDataURL(link, { width: 240, margin: 1 }) });
});

router.get('/', async (req, res) => {
  res.json({ bills: await db.many(
    `SELECT b.bill_no, b.token, b.total, b.created_at, c.name AS customer
       FROM bills b LEFT JOIN customers c ON c.id = b.customer_id AND c.shop_id = b.shop_id
      WHERE b.shop_id=$1 ORDER BY b.id DESC LIMIT 20`, [req.user.shop_id]) });
});

// Create a bill. Stock, bill and credit are saved in one transaction.
router.post('/', async (req, res) => {
  const b = req.body;
  const shop = req.user.shop;
  const settings = settingsOf(shop);
  const clientRef = v.str(b.client_ref, 'Reference', { min: 8, max: 40 });
  if (!Array.isArray(b.items) || !b.items.length) v.bad('The cart is empty');
  if (b.items.length > 200) v.bad('Too many items on one bill');

  const wanted = new Map(); // product id -> quantity
  for (const item of b.items) {
    const pid = v.id(item && item.product_id, 'Product');
    const qty = v.num(item.qty, 'Quantity', { min: 0.001, max: 100000, decimals: 3 });
    wanted.set(pid, (wanted.get(pid) || 0) + qty);
  }
  const pay = b.payments || {};
  const cash = v.num(pay.cash, 'Cash', { def: 0 });
  const upi = v.num(pay.upi, 'UPI', { def: 0 });
  const credit = v.num(pay.credit, 'Credit', { def: 0 });
  if (upi > 0 && b.upi_received !== true) v.bad('Tick "UPI payment received" first');
  if (credit > 0 && !settings.credit_on) v.bad('Credit is switched off for this shop');
  const counter = v.num(b.counter, 'Counter', { min: 1, max: settings.counters, decimals: 0, def: 1 });
  const gstApplied = settings.gst_on && b.gst !== false;

  const hasCustomer = b.customer && String(b.customer.phone || '').trim() !== '';
  if (credit > 0 && !hasCustomer) v.bad('Credit needs the customer phone number');
  const custPhone = hasCustomer ? v.phone(b.customer.phone, 'Customer phone') : null;
  const custName = hasCustomer ? v.str(b.customer.name, 'Customer name', { max: 80 }) : '';

  const result = await db.tx(async (c) => {
    const shopId = req.user.shop_id;
    // Locking the shop row numbers bills one at a time.
    await c.query('SELECT id FROM shops WHERE id=$1 FOR UPDATE', [shopId]);
    // A repeated tap or retry returns the bill already made.
    const done = (await c.query('SELECT bill_no, token FROM bills WHERE shop_id=$1 AND client_ref=$2',
      [shopId, clientRef])).rows[0];
    if (done) return done;

    const found = (await c.query(
      `SELECT *, (expiry < (now() AT TIME ZONE 'Asia/Kolkata')::date) AS expired
         FROM products WHERE shop_id=$1 AND id = ANY($2::int[]) AND active
        ORDER BY id FOR UPDATE`, [shopId, [...wanted.keys()]])).rows;
    if (found.length !== wanted.size) v.bad('A product in the cart no longer exists. Remove it and try again.');

    const items = found.map((p) => {
      const qty = Math.round(wanted.get(p.id) * 1000) / 1000;
      if (!LOOSE_UNITS.includes(p.unit) && !Number.isInteger(qty)) v.bad(`${p.name}: quantity must be a whole number`);
      if (qty > p.stock) throw new v.HttpError(409, `${p.name}: only ${p.stock} ${p.unit} in stock`, 'stock');
      return { ...p, qty, price: unitPrice(p.price, p.discount_pct) };
    });

    const expired = items.filter((p) => p.expired).map((p) => p.name);
    if (expired.length) {
      // Expired medicines can never be sold. Other shops may confirm after a warning.
      if (shop.store_type === 'medical') v.bad(`Expired medicine cannot be sold: ${expired.join(', ')}`);
      if (b.confirm_expired !== true) throw new v.HttpError(409, `Expired item(s): ${expired.join(', ')}`, 'expired');
    }
    if (settings.prescription_on && items.some((p) => p.prescription) && b.prescription_checked !== true) {
      v.bad('Confirm that you have checked the prescription');
    }

    const calc = calcBill(items, gstApplied, settings.prices_include_gst);
    if (paise(cash) + paise(upi) + paise(credit) !== paise(calc.total)) {
      v.bad(`Payments must add up to exactly ₹${calc.total.toFixed(2)}`);
    }

    let customerId = null;
    if (hasCustomer) {
      let cust = (await c.query('SELECT * FROM customers WHERE shop_id=$1 AND phone=$2 FOR UPDATE',
        [shopId, custPhone])).rows[0];
      if (!cust) {
        cust = (await c.query(
          'INSERT INTO customers (shop_id, name, phone, credit_limit) VALUES ($1,$2,$3,$4) RETURNING *',
          [shopId, custName || 'Customer', custPhone, settings.default_credit_limit])).rows[0];
      }
      customerId = cust.id;
      if (credit > 0) {
        const { due } = (await c.query(
          `SELECT (SELECT coalesce(sum(paid_credit),0) FROM bills WHERE shop_id=$1 AND customer_id=$2)
                - (SELECT coalesce(sum(amount),0) FROM credit_payments WHERE shop_id=$1 AND customer_id=$2) AS due`,
          [shopId, customerId])).rows[0];
        if (paise(due) + paise(credit) > paise(cust.credit_limit) && b.confirm_over_limit !== true) {
          throw new v.HttpError(409,
            `Credit limit ₹${cust.credit_limit} will be crossed. Already due: ₹${due}.`, 'over_limit');
        }
      }
    }

    const billNo = (await c.query(
      'UPDATE shops SET last_bill_no = last_bill_no + 1 WHERE id=$1 RETURNING last_bill_no', [shopId])).rows[0].last_bill_no;
    const token = crypto.randomBytes(16).toString('hex');
    const bill = (await c.query(
      `INSERT INTO bills (shop_id, bill_no, token, client_ref, user_id, customer_id, counter, gst_applied,
                          subtotal, gst_amount, total, paid_cash, paid_upi, paid_credit)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
      [shopId, billNo, token, clientRef, req.user.id, customerId, counter, gstApplied,
        calc.subtotal, calc.gst, calc.total, cash, upi, credit])).rows[0];

    for (const [i, p] of items.entries()) {
      await c.query(
        `INSERT INTO bill_items (shop_id, bill_id, product_id, name, unit, batch, expiry, qty, price,
                                 cost_price, gst_rate, gst_amount, total)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [shopId, bill.id, p.id, p.name, p.unit, p.batch, p.expiry, p.qty, p.price, p.cost_price,
          gstApplied ? p.gst_rate : 0, calc.lines[i].gst, calc.lines[i].total]);
      await c.query('UPDATE products SET stock = stock - $1 WHERE id=$2 AND shop_id=$3', [p.qty, p.id, shopId]);
    }
    return { bill_no: billNo, token };
  });
  res.status(201).json(result);
});

module.exports = router;
