const router = require('express').Router();
const bcrypt = require('bcrypt');
const limit = require('../lib/limit');
const db = require('../lib/db');
const v = require('../lib/validate');
const { STORE_TYPES, UNITS, LOOSE_UNITS, defaultsFor, settingsOf } = require('../lib/store');
const { requireLogin } = require('../middleware/auth');

const loginLimit = limit({
  windowMs: 15 * 60 * 1000, limit: 10, skipSuccessfulRequests: true,
  message: { error: 'Too many failed attempts. Try again in 15 minutes.' },
});
// Also limit guesses at one account, even if they come from many addresses.
const accountLimit = limit({
  windowMs: 15 * 60 * 1000, limit: 30, skipSuccessfulRequests: true,
  keyGenerator: (req) => String(req.body.username || '').trim().toLowerCase().slice(0, 40),
  message: { error: 'Too many failed attempts for this account. Try again in 15 minutes.' },
});
const registerLimit = limit({
  windowMs: 60 * 60 * 1000, limit: 10,
  message: { error: 'Too many registrations from this network. Try later.' },
});

// Give a fresh session id at login (prevents session fixation).
const startSession = (req, userId) => new Promise((resolve, reject) => {
  req.session.regenerate((err) => {
    if (err) return reject(err);
    req.session.userId = userId;
    req.session.save((e) => (e ? reject(e) : resolve()));
  });
});

router.post('/register', registerLimit, async (req, res) => {
  const b = req.body;
  const shopName = v.str(b.shop_name, 'Shop name', { min: 2 });
  const type = v.str(b.store_type, 'Store type');
  if (!Object.hasOwn(STORE_TYPES, type)) v.bad('Choose a store type');
  const name = v.str(b.name, 'Your name', { min: 2, max: 80 });
  const username = v.username(b.username);
  const hash = await bcrypt.hash(v.password(b.password), 11);

  let userId;
  try {
    userId = await db.tx(async (c) => {
      const shop = (await c.query(
        'INSERT INTO shops (name, store_type, settings) VALUES ($1,$2,$3) RETURNING id',
        [shopName, type, defaultsFor(type)])).rows[0];
      return (await c.query(
        `INSERT INTO users (shop_id, name, username, password_hash, role)
         VALUES ($1,$2,$3,$4,'owner') RETURNING id`, [shop.id, name, username, hash])).rows[0].id;
    });
  } catch (err) {
    if (err.code === '23505') throw new v.HttpError(409, 'That username is already taken');
    throw err;
  }
  await startSession(req, userId);
  res.status(201).json({ ok: true });
});

// Used when the username does not exist, so both cases take the same time.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 11);

router.post('/login', loginLimit, accountLimit, async (req, res) => {
  const username = v.str(req.body.username, 'Username', { min: 1, max: 40 }).toLowerCase();
  const pass = typeof req.body.password === 'string' ? req.body.password : '';
  const user = await db.one('SELECT id, password_hash FROM users WHERE username=$1 AND active', [username]);
  const ok = await bcrypt.compare(pass, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) throw new v.HttpError(401, 'Wrong username or password');
  await startSession(req, user.id);
  res.json({ ok: true });
});

router.post('/logout', (req, res, next) => {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('shopsmart.sid');
    res.json({ ok: true });
  });
});

router.get('/me', requireLogin, (req, res) => {
  const { shop, name, username, role } = req.user;
  const settings = settingsOf(shop);
  res.json({
    user: { name, username, role },
    shop: {
      name: shop.name, store_type: shop.store_type, phone: shop.phone,
      address: shop.address, gstin: shop.gstin, upi_id: shop.upi_id, settings,
    },
    units: UNITS[shop.store_type],
    loose_units: LOOSE_UNITS,
  });
});

router.post('/password', requireLogin, loginLimit, async (req, res) => {
  const user = await db.one('SELECT password_hash FROM users WHERE id=$1', [req.user.id]);
  if (!(await bcrypt.compare(String(req.body.current || ''), user.password_hash))) {
    throw new v.HttpError(400, 'Current password is wrong');
  }
  const hash = await bcrypt.hash(v.password(req.body.password), 11);
  await db.query('UPDATE users SET password_hash=$1 WHERE id=$2', [hash, req.user.id]);
  // Sign out other devices.
  await db.query(`DELETE FROM session WHERE sess->>'userId' = $1 AND sid <> $2`,
    [String(req.user.id), req.sessionID]);
  res.json({ ok: true });
});

module.exports = router;
