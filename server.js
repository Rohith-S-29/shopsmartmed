require('dotenv').config({ quiet: true });
const path = require('path');
const express = require('express');
const session = require('express-session');
const PgStore = require('connect-pg-simple')(session);
const helmet = require('helmet');
const limit = require('./lib/limit');
const applySchema = require('./lib/schema');
const db = require('./lib/db');
const { loadUser, sameSiteOnly } = require('./middleware/auth');

const isProd = process.env.NODE_ENV === 'production';
let secret = process.env.SESSION_SECRET;
if (!secret || secret.length < 32) {
  if (isProd) {
    console.error('SESSION_SECRET must be set to at least 32 random characters.');
    process.exit(1);
  }
  secret = require('crypto').randomBytes(32).toString('hex');
}

const app = express();
app.set('trust proxy', 1); // Render puts one proxy in front of the app

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'"],
      imgSrc: ["'self'", 'data:'], objectSrc: ["'none'"], frameAncestors: ["'none'"],
      formAction: ["'self'"],
      upgradeInsecureRequests: isProd ? [] : null,
    },
  },
  referrerPolicy: { policy: 'no-referrer' }, // keeps secret invoice links private
}));
// No CORS headers are sent, so other websites cannot read this API.

app.use(express.static(path.join(__dirname, 'public')));
app.get('/healthz', (req, res) => res.send('ok'));

const api = express.Router();
api.use(limit({ windowMs: 60 * 1000, limit: 600 }));
api.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
api.use(sameSiteOnly);
api.use(express.json({ limit: '2mb' }));
api.use((req, res, next) => { req.body = req.body || {}; next(); });
api.use('/public', require('./routes/public'));

const sessions = session({
  store: new PgStore({ pool: db.pool, tableName: 'session' }),
  name: 'shopsmart.sid',
  secret,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: 7 * 24 * 60 * 60 * 1000 },
});
api.use(sessions, loadUser);
api.use('/auth', require('./routes/auth'));
api.use('/products', require('./routes/products'));
api.use('/bills', require('./routes/bills'));
api.use('/customers', require('./routes/customers'));
api.use('/reports', require('./routes/reports'));
api.use('/settings', require('./routes/settings'));
api.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use('/api', api);

// ---- Pages ----
const shell = require('./lib/page');
const page = (name) => (req, res) => res.type('html').send(shell(name));
const guard = (ownerOnly) => [sessions, loadUser, (req, res, next) => {
  if (!req.user) return res.redirect('/login');
  if (ownerOnly && req.user.role !== 'owner') return res.redirect('/billing');
  res.set('Cache-Control', 'no-store');
  next();
}];

app.get('/', sessions, loadUser, (req, res) => {
  if (!req.user) return res.redirect('/login');
  res.redirect(req.user.role === 'owner' ? '/dashboard' : '/billing');
});
app.get('/login', page('login'));
app.get('/register', page('register'));
app.get('/i/:token', page('invoice'));
for (const name of ['billing', 'products', 'customers', 'feedback']) app.get(`/${name}`, guard(false), page(name));
for (const name of ['dashboard', 'expiry', 'settings']) app.get(`/${name}`, guard(true), page(name));

app.use((req, res) => res.status(404).send('Page not found'));

// One place for errors: clear message to the user, details only in the log.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({
    error: status >= 500 ? 'Something went wrong. Please try again.' : err.message,
    code: err.code && status < 500 ? err.code : undefined,
    details: err.details,
  });
});

const port = process.env.PORT || 3000;
applySchema()
  .then(() => app.listen(port, () => console.log(`ShopSmart running on port ${port}`)))
  .catch((err) => {
    console.error('Could not prepare the database. Check DATABASE_URL.', err.message);
    process.exit(1);
  });
