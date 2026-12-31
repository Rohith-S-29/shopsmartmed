// PostgreSQL connection shared by the whole app.
require('dotenv').config({ quiet: true });
const { Pool, types } = require('pg');

types.setTypeParser(1700, Number);      // NUMERIC -> number
types.setTypeParser(1082, (v) => v);    // DATE    -> 'YYYY-MM-DD' (no timezone shifts)

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is missing. Add it to your .env file.');
  process.exit(1);
}

const url = new URL(process.env.DATABASE_URL);
const isLocal = ['localhost', '127.0.0.1'].includes(url.hostname);
url.searchParams.delete('sslmode'); // the ssl option below decides

const pool = new Pool({
  connectionString: url.toString(),
  // Supabase needs an encrypted connection. Its certificate authority is not in
  // Node's default list, so the certificate is not verified.
  ssl: isLocal ? false : { rejectUnauthorized: false },
  max: 8,
});
pool.on('error', (err) => console.error('Database connection error:', err.message));

// Run fn inside one transaction: everything is saved, or nothing is.
async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

const query = (text, params) => pool.query(text, params);
const one = async (text, params) => (await pool.query(text, params)).rows[0];
const many = async (text, params) => (await pool.query(text, params)).rows;

module.exports = { pool, tx, query, one, many };
