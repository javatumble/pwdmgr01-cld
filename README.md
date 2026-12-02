# Password Manager

A simple local website to store website URLs, usernames and passwords, organized by category.
Built with HTML, CSS, vanilla JavaScript, Node.js, Express and SQLite3.

> **Passwords are stored in plain text** in `passwords.db` (as requested). The server listens on
> `127.0.0.1` only, so it is reachable just from your own computer. Don't expose it to a network
> and keep the `passwords.db` file private.

## Run it

```bash
npm install
npm start
```

Then open http://localhost:3000

Optional environment variables: `PORT` (default 3000) and `HOST` (default 127.0.0.1).

## Login

- The first time you open the app you'll be asked to create a username and password (at least
  8 characters). After that, every visit starts at the login page.
- Sessions last 7 days or until you click **Log out**. After 5 wrong attempts the login is locked
  for 15 minutes.
- Use **Change login password** in the sidebar to update it (this logs out other sessions).
- The login password is stored as a salted hash. Vault passwords stay in plain text, as requested.
- Forgot the login password? Stop the app and run `npm run reset-login`. It only removes the
  login account; your entries and categories are kept. Then create a new login on next start.
- Cookies are not marked `Secure` because the app runs on plain `http://localhost`. If you ever
  put it behind HTTPS, add the `Secure` flag in `server.js`.

## Features

- Add, edit, delete and view entries (title, URL, username, password, notes)
- Categories (Banks, Emails, Home Utilities, Internet Services, Shopping, Social Media are
  created on first run); add, rename and delete your own. Deleting a category keeps its entries
  as "Uncategorized".
- Show/hide and copy buttons for passwords and usernames
- Password generator in the entry form
- **Export** (Export button): download everything grouped by category, or a single category, as
  CSV or plain text
- **Import** (Import button): load entries from a CSV or plain-text file, or paste the data in.
  Categories that don't exist yet are created automatically, and entries that already exist are
  skipped (can be turned off). Re-importing an exported file works.
- Search across title, URL, username and notes
- Data lives in `passwords.db` next to `server.js`; back it up by copying that file

## Tests

```bash
npm install
npx playwright install chromium   # once, for the browser tests
npm test                          # Jest: unit and API tests
npm run test:e2e                  # Playwright: browser tests (desktop and phone)
```

The tests use their own temporary databases and never touch `passwords.db`. See
[TESTING.md](TESTING.md) for all commands, what is covered, how to run a single test, other
browsers, and troubleshooting.

## Structure

```
server.js          Express API + SQLite
transfer.js        CSV / plain-text import and export helpers
public/index.html  Page
public/login.html  Login / first-run setup page (login.js)
reset-login.js     Removes the login account if you forget it
public/style.css   Styles
public/app.js      Frontend logic
```
