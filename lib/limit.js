// Rate limiter that identifies the visitor correctly on Render.
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

// Render sits behind Cloudflare, which puts the real visitor address in this
// header (and overwrites anything the visitor sends). Elsewhere it is ignored.
const clientIp = (req) => (process.env.RENDER && req.get('cf-connecting-ip')) || req.ip;

module.exports = (options) => rateLimit({
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => ipKeyGenerator(clientIp(req)),
  ...options,
});
