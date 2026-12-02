// Forgot your login? Run:  npm run reset-login
// This removes the login account only. Your saved entries and categories are NOT touched.
// The next time you open the app you'll be asked to create a new username and password.
const sqlite3 = require('sqlite3');
const path = require('path');

const db = new sqlite3.Database(path.join(__dirname, 'passwords.db'));

db.serialize(() => {
  db.run('CREATE TABLE IF NOT EXISTS auth (id INTEGER PRIMARY KEY CHECK (id = 1), username TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL)');
  db.run('CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)');
  db.run('DELETE FROM auth');
  db.run('DELETE FROM sessions', (err) => {
    if (err) {
      console.error('Could not reset the login:', err.message);
      process.exitCode = 1;
    } else {
      console.log('Login reset. Start the app and create a new username and password.');
    }
  });
});
db.close();
