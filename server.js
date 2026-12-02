const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const crypto = require('crypto');
const { toCsv, toText, parseCsvRecords, parseTextRecords, detectFormat } = require('./transfer');

const PORT = process.env.PORT || 3000;
// Bound to localhost only, because passwords are stored unencrypted.
const HOST = process.env.HOST || '127.0.0.1';

// DB_PATH lets the automated tests use an in-memory or temporary database.
const db = new sqlite3.Database(process.env.DB_PATH || path.join(__dirname, 'passwords.db'));

// Promise helpers around sqlite3
const run = (sql, params = []) =>
  new Promise((resolve, reject) =>
    db.run(sql, params, function (err) {
      err ? reject(err) : resolve({ id: this.lastID, changes: this.changes });
    })
  );
const all = (sql, params = []) =>
  new Promise((resolve, reject) =>
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)))
  );
const get = (sql, params = []) =>
  new Promise((resolve, reject) =>
    db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)))
  );

async function initDb() {
  await run('PRAGMA foreign_keys = ON');
  await run(`CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE
  )`);
  await run(`CREATE TABLE IF NOT EXISTS entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    url TEXT,
    username TEXT,
    password TEXT,
    notes TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);

  // Single login account (id is always 1) and login sessions
  await run(`CREATE TABLE IF NOT EXISTS auth (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    username TEXT NOT NULL,
    salt TEXT NOT NULL,
    hash TEXT NOT NULL
  )`);
  await run(`CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL
  )`);

  const { n } = await get('SELECT COUNT(*) AS n FROM categories');
  if (n === 0) {
    const defaults = ['Banks', 'Emails', 'Home Utilities', 'Internet Services', 'Shopping', 'Social Media'];
    for (const name of defaults) {
      await run('INSERT INTO categories (name) VALUES (?)', [name]);
    }
  }
}

const app = express();
app.use(express.json({ limit: '10mb' }));
// ---------- Authentication ----------
const SESSION_MS = 7 * 24 * 60 * 60 * 1000; // stay logged in for 7 days
const COOKIE = 'vault_sid';
const MIN_PASSWORD = 8;
const publicDir = path.join(__dirname, 'public');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const scrypt = (pw, salt) =>
  new Promise((resolve, reject) => crypto.scrypt(pw, salt, 64, (e, key) => (e ? reject(e) : resolve(key))));

// The login password is stored as a salted scrypt hash (never in plain text).
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt);
  return { salt: salt.toString('hex'), hash: key.toString('hex') };
}
async function verifyPassword(pw, saltHex, hashHex) {
  const key = await scrypt(pw, Buffer.from(saltHex, 'hex'));
  const expected = Buffer.from(hashHex, 'hex');
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

function getToken(req) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
  }
  return null;
}
async function currentSession(req) {
  const token = getToken(req);
  if (!token) return null;
  const row = await get('SELECT token_hash FROM sessions WHERE token_hash = ? AND expires_at > ?', [sha256(token), Date.now()]);
  return row ? row.token_hash : null;
}
async function startSession(res) {
  const token = crypto.randomBytes(32).toString('hex');
  await run('DELETE FROM sessions WHERE expires_at <= ?', [Date.now()]);
  await run('INSERT INTO sessions (token_hash, expires_at) VALUES (?, ?)', [sha256(token), Date.now() + SESSION_MS]);
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}`);
}
function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
}
async function requireAuth(req, res, next) {
  try {
    if (await currentSession(req)) return next();
    res.status(401).json({ error: 'Please log in.' });
  } catch (e) { next(e); }
}

// Lock out after 5 wrong passwords for 15 minutes.
const attempts = new Map();
const lockMinutes = (ip) => {
  const a = attempts.get(ip);
  return a && a.lockedUntil > Date.now() ? Math.ceil((a.lockedUntil - Date.now()) / 60000) : 0;
};
const recordFailure = (ip) => {
  const a = attempts.get(ip) || { count: 0, lockedUntil: 0 };
  a.count++;
  if (a.count >= 5) { a.lockedUntil = Date.now() + 15 * 60 * 1000; a.count = 0; }
  attempts.set(ip, a);
};

app.get('/api/auth/status', async (req, res, next) => {
  try {
    const user = await get('SELECT username FROM auth WHERE id = 1');
    const authenticated = !!(await currentSession(req));
    res.json({ configured: !!user, authenticated, username: authenticated && user ? user.username : undefined });
  } catch (e) { next(e); }
});

// First run only: create the login account.
app.post('/api/auth/setup', async (req, res, next) => {
  try {
    if (await get('SELECT 1 FROM auth WHERE id = 1')) {
      return res.status(403).json({ error: 'An account already exists. Please log in.' });
    }
    const username = String(req.body.username || '').trim();
    const password = req.body.password;
    if (!username) return res.status(400).json({ error: 'Username is required.' });
    if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
      return res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD} characters.` });
    }
    const { salt, hash } = await hashPassword(password);
    await run('INSERT INTO auth (id, username, salt, hash) VALUES (1, ?, ?, ?)', [username, salt, hash]);
    await startSession(res);
    res.status(201).json({ ok: true });
  } catch (e) { next(e); }
});

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const ip = req.socket.remoteAddress;
    const mins = lockMinutes(ip);
    if (mins) return res.status(429).json({ error: `Too many failed attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.` });

    const user = await get('SELECT * FROM auth WHERE id = 1');
    if (!user) return res.status(409).json({ error: 'No account has been set up yet.' });

    const { username, password } = req.body;
    const passwordOk = typeof password === 'string' && (await verifyPassword(password, user.salt, user.hash));
    const usernameOk = String(username || '').trim().toLowerCase() === user.username.toLowerCase();
    if (!passwordOk || !usernameOk) {
      recordFailure(ip);
      return res.status(401).json({ error: 'Invalid username or password.' });
    }
    attempts.delete(ip);
    await startSession(res);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

app.post('/api/auth/logout', async (req, res, next) => {
  try {
    const token = getToken(req);
    if (token) await run('DELETE FROM sessions WHERE token_hash = ?', [sha256(token)]);
    clearSessionCookie(res);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

app.post('/api/auth/change-password', requireAuth, async (req, res, next) => {
  try {
    const { current_password, new_password } = req.body;
    const user = await get('SELECT * FROM auth WHERE id = 1');
    if (typeof current_password !== 'string' || !(await verifyPassword(current_password, user.salt, user.hash))) {
      return res.status(400).json({ error: 'The current password is incorrect.' });
    }
    if (typeof new_password !== 'string' || new_password.length < MIN_PASSWORD) {
      return res.status(400).json({ error: `New password must be at least ${MIN_PASSWORD} characters.` });
    }
    const { salt, hash } = await hashPassword(new_password);
    await run('UPDATE auth SET salt = ?, hash = ? WHERE id = 1', [salt, hash]);
    // Log out every other session; keep this one.
    await run('DELETE FROM sessions WHERE token_hash != ?', [await currentSession(req)]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// Every other /api route below requires a login.
app.use('/api', requireAuth);

// Pages: the vault needs a login, the login page is public.
app.get(['/', '/index.html'], async (req, res, next) => {
  try {
    if (!(await currentSession(req))) return res.redirect('/login');
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(publicDir, 'index.html'));
  } catch (e) { next(e); }
});
app.get(['/login', '/login.html'], async (req, res, next) => {
  try {
    if (await currentSession(req)) return res.redirect('/');
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(publicDir, 'login.html'));
  } catch (e) { next(e); }
});
app.use(express.static(publicDir, { index: false }));

const clean = (v) => (typeof v === 'string' ? v.trim() : v);

// ---------- Categories ----------
app.get('/api/categories', async (req, res, next) => {
  try {
    const rows = await all(`
      SELECT c.id, c.name, COUNT(e.id) AS count
      FROM categories c LEFT JOIN entries e ON e.category_id = c.id
      GROUP BY c.id ORDER BY c.name COLLATE NOCASE`);
    const { n } = await get('SELECT COUNT(*) AS n FROM entries WHERE category_id IS NULL');
    res.json({ categories: rows, uncategorized: n });
  } catch (e) { next(e); }
});

app.post('/api/categories', async (req, res, next) => {
  try {
    const name = clean(req.body.name);
    if (!name) return res.status(400).json({ error: 'Category name is required.' });
    const r = await run('INSERT INTO categories (name) VALUES (?)', [name]);
    res.status(201).json({ id: r.id, name });
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return res.status(409).json({ error: 'That category already exists.' });
    next(e);
  }
});

app.put('/api/categories/:id', async (req, res, next) => {
  try {
    const name = clean(req.body.name);
    if (!name) return res.status(400).json({ error: 'Category name is required.' });
    const r = await run('UPDATE categories SET name = ? WHERE id = ?', [name, req.params.id]);
    if (!r.changes) return res.status(404).json({ error: 'Category not found.' });
    res.json({ id: Number(req.params.id), name });
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return res.status(409).json({ error: 'That category already exists.' });
    next(e);
  }
});

// Deleting a category keeps its entries; they become "Uncategorized".
app.delete('/api/categories/:id', async (req, res, next) => {
  try {
    await run('UPDATE entries SET category_id = NULL WHERE category_id = ?', [req.params.id]);
    const r = await run('DELETE FROM categories WHERE id = ?', [req.params.id]);
    if (!r.changes) return res.status(404).json({ error: 'Category not found.' });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// ---------- Entries ----------
app.get('/api/entries', async (req, res, next) => {
  try {
    const where = [];
    const params = [];
    const { category, q } = req.query;
    if (category === 'none') where.push('e.category_id IS NULL');
    else if (category) { where.push('e.category_id = ?'); params.push(category); }
    if (q) {
      where.push('(e.title LIKE ? OR e.url LIKE ? OR e.username LIKE ? OR e.notes LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }
    const rows = await all(`
      SELECT e.*, c.name AS category_name
      FROM entries e LEFT JOIN categories c ON c.id = e.category_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY e.title COLLATE NOCASE`, params);
    res.json(rows);
  } catch (e) { next(e); }
});

app.post('/api/entries', async (req, res, next) => {
  try {
    const { category_id, title, url, username, password, notes } = req.body;
    if (!clean(title)) return res.status(400).json({ error: 'Title is required.' });
    const r = await run(
      `INSERT INTO entries (category_id, title, url, username, password, notes)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [category_id || null, clean(title), clean(url) || '', clean(username) || '', password || '', notes || '']
    );
    res.status(201).json(await get('SELECT * FROM entries WHERE id = ?', [r.id]));
  } catch (e) { next(e); }
});

app.put('/api/entries/:id', async (req, res, next) => {
  try {
    const { category_id, title, url, username, password, notes } = req.body;
    if (!clean(title)) return res.status(400).json({ error: 'Title is required.' });
    const r = await run(
      `UPDATE entries SET category_id = ?, title = ?, url = ?, username = ?, password = ?, notes = ?,
       updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [category_id || null, clean(title), clean(url) || '', clean(username) || '', password || '', notes || '', req.params.id]
    );
    if (!r.changes) return res.status(404).json({ error: 'Entry not found.' });
    res.json(await get('SELECT * FROM entries WHERE id = ?', [req.params.id]));
  } catch (e) { next(e); }
});

app.delete('/api/entries/:id', async (req, res, next) => {
  try {
    const r = await run('DELETE FROM entries WHERE id = ?', [req.params.id]);
    if (!r.changes) return res.status(404).json({ error: 'Entry not found.' });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// ---------- Export ----------
// GET /api/export?format=csv|txt&category=all|none|<id>
app.get('/api/export', async (req, res, next) => {
  try {
    const format = req.query.format === 'txt' ? 'txt' : 'csv';
    const category = req.query.category || 'all';
    const where = [];
    const params = [];
    let label = 'all-categories';

    if (category === 'none') {
      where.push('e.category_id IS NULL');
      label = 'uncategorized';
    } else if (category !== 'all') {
      const cat = await get('SELECT name FROM categories WHERE id = ?', [category]);
      if (!cat) return res.status(404).json({ error: 'Category not found.' });
      where.push('e.category_id = ?');
      params.push(category);
      label = cat.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'category';
    }

    const rows = await all(`
      SELECT e.*, COALESCE(c.name, 'Uncategorized') AS category_name
      FROM entries e LEFT JOIN categories c ON c.id = e.category_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY (c.name IS NULL), c.name COLLATE NOCASE, e.title COLLATE NOCASE`, params);

    const date = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', format === 'csv' ? 'text/csv; charset=utf-8' : 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="passwords-${label}-${date}.${format}"`);
    // The BOM makes Excel open UTF-8 CSV files correctly; the importer strips it.
    res.send(format === 'csv' ? '﻿' + toCsv(rows) : toText(rows));
  } catch (e) { next(e); }
});

// ---------- Import ----------
// POST /api/import  { content, format: 'auto'|'csv'|'txt', default_category_id, skip_duplicates }
app.post('/api/import', async (req, res, next) => {
  try {
    const { content, format, default_category_id, skip_duplicates = true } = req.body;
    if (typeof content !== 'string' || !content.trim()) {
      return res.status(400).json({ error: 'There is no data to import.' });
    }

    const fmt = format === 'csv' || format === 'txt' ? format : detectFormat(content);
    let records;
    try {
      records = fmt === 'csv' ? parseCsvRecords(content) : parseTextRecords(content);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    if (!records.length) {
      return res.status(400).json({ error: `No entries were found. Check that the data is in ${fmt === 'csv' ? 'CSV' : 'plain text'} format.` });
    }

    let defaultName = '';
    if (default_category_id) {
      const c = await get('SELECT name FROM categories WHERE id = ?', [default_category_id]);
      if (c) defaultName = c.name;
    }

    const cats = new Map((await all('SELECT id, name FROM categories')).map((c) => [c.name.toLowerCase(), c.id]));
    let added = 0, skipped = 0, newCategories = 0;

    await run('BEGIN');
    try {
      for (const r of records) {
        const title = r.title || r.url || r.username;
        if (!title) { skipped++; continue; }

        const catName = (r.category || defaultName || '').trim();
        let categoryId = null;
        if (catName && catName.toLowerCase() !== 'uncategorized') {
          const key = catName.toLowerCase();
          if (!cats.has(key)) {
            const ins = await run('INSERT INTO categories (name) VALUES (?)', [catName]);
            cats.set(key, ins.id);
            newCategories++;
          }
          categoryId = cats.get(key);
        }

        if (skip_duplicates) {
          const dup = await get(
            `SELECT id FROM entries WHERE title = ? AND url = ? AND username = ? AND password = ?
             AND IFNULL(category_id, 0) = IFNULL(?, 0)`,
            [title, r.url, r.username, r.password, categoryId]
          );
          if (dup) { skipped++; continue; }
        }

        await run(
          `INSERT INTO entries (category_id, title, url, username, password, notes) VALUES (?, ?, ?, ?, ?, ?)`,
          [categoryId, title, r.url, r.username, r.password, r.notes]
        );
        added++;
      }
      await run('COMMIT');
    } catch (err) {
      await run('ROLLBACK').catch(() => {});
      throw err;
    }
    res.json({ added, skipped, newCategories, format: fmt });
  } catch (e) { next(e); }
});

// Error handler
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

// Start listening only when run directly (`node server.js`). When a test file
// `require`s this module it gets the app without a running server.
if (require.main === module) {
  initDb()
    .then(() => app.listen(PORT, HOST, () => console.log(`Password manager running at http://${HOST}:${PORT}`)))
    .catch((e) => { console.error('Failed to start:', e); process.exit(1); });
}

module.exports = { app, initDb, db };
