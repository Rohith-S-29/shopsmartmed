// npm run db:setup  -  creates the tables using DATABASE_URL.
const db = require('../lib/db');
const applySchema = require('../lib/schema');

(async () => {
  try {
    await applySchema();
    console.log('Database is ready.');
  } catch (err) {
    console.error('Setup failed:', err.message);
    process.exitCode = 1;
  } finally {
    await db.pool.end();
  }
})();
