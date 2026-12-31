const router = require('express').Router();
const bcrypt = require('bcrypt');
const db = require('../lib/db');
const v = require('../lib/validate');
const { STORE_TYPES, defaultsFor, settingsOf } = require('../lib/store');
const { requireLogin, requireOwner } = require('../middleware/auth');

router.post('/feedback', requireLogin, async (req, res) => {
  const message = v.str(req.body.message, 'Message', { min: 3, max: 1000 });
  await db.query('INSERT INTO feedback (shop_id, user_id, message) VALUES ($1,$2,$3)',
    [req.user.shop_id, req.user.id, message]);
  res.status(201).json({ ok: true });
});

router.put('/shop', requireOwner, async (req, res) => {
  const b = req.body;
  const name = v.str(b.name, 'Shop name', { min: 2 });
  const phone = b.phone ? v.phone(b.phone) : '';
  const address = v.str(b.address, 'Address', { max: 300 });
  const gstin = v.str(b.gstin, 'GSTIN', { max: 15 }).toUpperCase();
  if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(gstin)) v.bad('GSTIN format is not valid');
  const upi = v.str(b.upi_id, 'UPI ID', { max: 80 });
  if (upi && !/^[\w.-]{2,}@[a-zA-Z][a-zA-Z0-9.-]+$/.test(upi)) v.bad('UPI ID should look like name@bank');
  await db.query('UPDATE shops SET name=$1, phone=$2, address=$3, gstin=$4, upi_id=$5 WHERE id=$6',
    [name, phone, address, gstin, upi, req.user.shop_id]);
  res.json({ ok: true });
});

// Changing the store type resets the toggles to that type's defaults.
router.put('/store-type', requireOwner, async (req, res) => {
  const type = v.str(req.body.store_type, 'Store type');
  if (!Object.hasOwn(STORE_TYPES, type)) v.bad('Choose a store type');
  const old = settingsOf(req.user.shop);
  const settings = {
    ...defaultsFor(type),
    near_expiry_days: old.near_expiry_days,
    default_credit_limit: old.default_credit_limit,
    prices_include_gst: old.prices_include_gst,
  };
  await db.query('UPDATE shops SET store_type=$1, settings=$2 WHERE id=$3', [type, settings, req.user.shop_id]);
  res.json({ ok: true });
});

router.put('/features', requireOwner, async (req, res) => {
  const settings = settingsOf(req.user.shop);
  for (const key of ['batch_required', 'expiry_required', 'location_on', 'gst_on', 'prescription_on',
    'generic_on', 'credit_on', 'barcode_first', 'prices_include_gst']) {
    if (typeof req.body[key] === 'boolean') settings[key] = req.body[key];
  }
  const int = (key, label, min, max) => {
    settings[key] = v.num(req.body[key], label, { min, max, decimals: 0, def: settings[key] });
  };
  int('counters', 'Counters', 1, 50);
  int('near_expiry_days', 'Near-expiry days', 1, 365);
  int('default_credit_limit', 'Default credit limit', 0, 1000000);
  await db.query('UPDATE shops SET settings=$1 WHERE id=$2', [settings, req.user.shop_id]);
  res.json({ ok: true });
});

// ---- Cashier logins ----
router.get('/cashiers', requireOwner, async (req, res) => {
  res.json({ cashiers: await db.many(
    `SELECT id, name, username, active FROM users WHERE shop_id=$1 AND role='cashier' ORDER BY id`,
    [req.user.shop_id]) });
});

router.post('/cashiers', requireOwner, async (req, res) => {
  const name = v.str(req.body.name, 'Name', { min: 2, max: 80 });
  const username = v.username(req.body.username);
  const hash = await bcrypt.hash(v.password(req.body.password), 11);
  try {
    await db.query(
      `INSERT INTO users (shop_id, name, username, password_hash, role) VALUES ($1,$2,$3,$4,'cashier')`,
      [req.user.shop_id, name, username, hash]);
  } catch (err) {
    if (err.code === '23505') throw new v.HttpError(409, 'That username is already taken');
    throw err;
  }
  res.status(201).json({ ok: true });
});

// Disable, enable or reset the password of a cashier.
router.put('/cashiers/:id', requireOwner, async (req, res) => {
  const userId = v.id(req.params.id);
  const active = typeof req.body.active === 'boolean' ? req.body.active : null;
  const hash = req.body.password ? await bcrypt.hash(v.password(req.body.password), 11) : null;
  const r = await db.query(
    `UPDATE users SET active=coalesce($1, active), password_hash=coalesce($2, password_hash)
      WHERE id=$3 AND shop_id=$4 AND role='cashier'`, [active, hash, userId, req.user.shop_id]);
  if (!r.rowCount) throw new v.HttpError(404, 'Cashier not found');
  if (hash || active === false) {
    await db.query(`DELETE FROM session WHERE sess->>'userId' = $1`, [String(userId)]);
  }
  res.json({ ok: true });
});

module.exports = router;
