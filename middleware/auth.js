// Login and role checks. The user is re-read from the database on every request,
// so a removed cashier loses access immediately.
const db = require('../lib/db');
const { HttpError } = require('../lib/validate');

async function loadUser(req, res, next) {
  if (req.session && req.session.userId) {
    const row = await db.one(
      `SELECT u.id, u.shop_id, u.name, u.username, u.role, row_to_json(s) AS shop
         FROM users u JOIN shops s ON s.id = u.shop_id
        WHERE u.id = $1 AND u.active`, [req.session.userId]);
    if (row) req.user = row;
  }
  next();
}

function requireLogin(req, res, next) {
  if (!req.user) return next(new HttpError(401, 'Please log in'));
  next();
}

function requireOwner(req, res, next) {
  if (!req.user) return next(new HttpError(401, 'Please log in'));
  if (req.user.role !== 'owner') return next(new HttpError(403, 'Only the shop owner can do this'));
  next();
}

// CSRF protection: changes are accepted only from this site's own pages.
function sameSiteOnly(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  let originOk = true;
  if (origin) {
    try { originOk = new URL(origin).host === req.get('host'); } catch { originOk = false; }
  }
  if (!originOk || req.get('x-requested-with') !== 'shopsmart') {
    return next(new HttpError(403, 'Request blocked'));
  }
  next();
}

module.exports = { loadUser, requireLogin, requireOwner, sameSiteOnly };
