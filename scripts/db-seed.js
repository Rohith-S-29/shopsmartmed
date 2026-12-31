// npm run db:seed  -  demo data for TESTING ONLY.
// Logins: demo_owner / demo_cashier. A random password is printed once,
// so no known password ever exists in a real database.
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const db = require('../lib/db');
const { defaultsFor } = require('../lib/store');

(async () => {
  try {
    if (process.env.NODE_ENV === 'production') throw new Error('Seeding is disabled in production');
    if (await db.one(`SELECT 1 FROM users WHERE username IN ('demo_owner','demo_cashier')`)) {
      console.log('Demo shop already exists. Nothing changed.');
      return;
    }
    const password = crypto.randomBytes(9).toString('base64url');
    const hash = await bcrypt.hash(password, 11);
    await db.tx(async (c) => {
      const shopId = (await c.query(
        `INSERT INTO shops (name, store_type, phone, address, upi_id, settings)
         VALUES ('Demo Medicals','medical','9876543210','Demo Road','demo@upi',$1) RETURNING id`,
        [defaultsFor('medical')])).rows[0].id;
      for (const [name, user, role] of [['Demo Owner', 'demo_owner', 'owner'], ['Demo Cashier', 'demo_cashier', 'cashier']]) {
        await c.query('INSERT INTO users (shop_id, name, username, password_hash, role) VALUES ($1,$2,$3,$4,$5)',
          [shopId, name, user, hash, role]);
      }
      const items = [
        ['Dolo 650', 'Paracetamol', '8901111111111', 'strip', 22, 30, 5, 120, 20, 'D650A', 400, 'Tablets', 'Rack A-1', false],
        ['Azithral 500', 'Azithromycin', '8902222222222', 'strip', 80, 118, 5, 40, 10, 'AZ12', 300, 'Antibiotics', 'Rack B-3', true],
        ['ORS Sachet', 'Oral rehydration salts', '8903333333333', 'pcs', 12, 21, 5, 8, 10, 'OR9', 30, 'General', 'Box 4', false],
      ];
      for (const p of items) {
        await c.query(
          `INSERT INTO products (shop_id, name, generic_name, barcode, unit, cost_price, price, gst_rate, stock,
             low_stock, batch, expiry, category, location, prescription)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, current_date + $12::int, $13,$14,$15)`, [shopId, ...p]);
      }
    });
    console.log('Demo data added (testing only).');
    console.log(`Usernames: demo_owner, demo_cashier\nPassword for both: ${password}`);
  } catch (err) {
    console.error('Seed failed:', err.message);
    process.exitCode = 1;
  } finally {
    await db.pool.end();
  }
})();
