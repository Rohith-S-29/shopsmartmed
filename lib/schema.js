// Creates any missing tables. Safe to run every time the app starts.
const fs = require('fs');
const path = require('path');
const db = require('./db');

module.exports = () => db.query(fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8'));
