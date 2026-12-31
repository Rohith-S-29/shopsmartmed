// Small input validators. Each throws an HttpError with a readable message.
class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const bad = (msg) => { throw new HttpError(400, msg); };

function str(value, label, { min = 0, max = 100 } = {}) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string' && typeof value !== 'number') bad(`${label} is invalid`);
  const s = String(value).trim().replace(/\u0000/g, '');
  if (s.length < min) bad(min > 1 ? `${label} needs at least ${min} characters` : `${label} is required`);
  if (s.length > max) bad(`${label} is too long (max ${max})`);
  return s;
}

function num(value, label, { min = 0, max = 9999999, decimals = 2, def } = {}) {
  if (value === undefined || value === null || String(value).trim() === '') {
    if (def !== undefined) return def;
    bad(`${label} is required`);
  }
  const n = Number(value);
  if (!Number.isFinite(n)) bad(`${label} must be a number`);
  if (n < min || n > max) bad(`${label} must be between ${min} and ${max}`);
  const f = 10 ** decimals;
  if (Math.abs(n * f - Math.round(n * f)) > 1e-6) bad(`${label} allows at most ${decimals} decimal places`);
  return Math.round(n * f) / f;
}

const id = (value, label = 'Id') => num(value, label, { min: 1, max: 2147483647, decimals: 0 });

function date(value, label) {
  const s = str(value, label, { max: 10 });
  if (!s) return null;
  const d = new Date(`${s}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) {
    bad(`${label} must be a real date (YYYY-MM-DD)`);
  }
  return s;
}

function phone(value, label = 'Phone') {
  let p = str(value, label, { max: 20 }).replace(/[\s-]/g, '').replace(/^(\+91|91(?=\d{10}$)|0)/, '');
  if (!/^[6-9]\d{9}$/.test(p)) bad(`${label} must be a 10-digit Indian mobile number`);
  return p;
}

const username = (v) => {
  const u = str(v, 'Username', { min: 3, max: 40 }).toLowerCase();
  if (!/^[a-z0-9._@-]+$/.test(u)) bad('Username may use letters, numbers and . _ @ - only');
  return u;
};

const password = (v) => {
  if (typeof v !== 'string' || v.length < 8) bad('Password needs at least 8 characters');
  if (Buffer.byteLength(v) > 72) bad('Password is too long');
  return v;
};

module.exports = { HttpError, bad, str, num, id, date, phone, username, password };
