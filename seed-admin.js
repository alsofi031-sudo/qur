// seed-admin.js
// Creates (or updates the password of) the admin account.
// Credentials are read ONLY from environment variables / .env — never
// written into source code — and stored as a bcrypt hash, never in plain text.
//
// Usage:
//   ADMIN_USERNAME=3mk ADMIN_PASSWORD='3mk.rambo' node seed-admin.js
// or set ADMIN_USERNAME / ADMIN_PASSWORD in your .env file and just run:
//   node seed-admin.js

require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('./src/db');

const username = process.env.ADMIN_USERNAME;
const password = process.env.ADMIN_PASSWORD;

if (!username || !password) {
  console.error('Set ADMIN_USERNAME and ADMIN_PASSWORD (in .env or the environment) before running this script.');
  process.exit(1);
}
if (password.length < 8) {
  console.error('ADMIN_PASSWORD should be at least 8 characters.');
  process.exit(1);
}

const hash = bcrypt.hashSync(password, 12);

const existing = db.prepare('SELECT id FROM admins WHERE username = ?').get(username);
if (existing) {
  db.prepare('UPDATE admins SET password_hash = ? WHERE username = ?').run(hash, username);
  console.log(`Admin "${username}" password updated.`);
} else {
  db.prepare('INSERT INTO admins (username, password_hash) VALUES (?, ?)').run(username, hash);
  console.log(`Admin "${username}" created.`);
}
console.log('Done. The plain-text password was not stored anywhere — only its bcrypt hash.');
