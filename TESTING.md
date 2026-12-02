# Testing guide

The project has two kinds of automated tests.

| Kind | Tool | Folder | What it checks | Needs a browser? |
| --- | --- | --- | --- | --- |
| Unit tests | Jest | `tests/unit` | The CSV and plain-text parsers and writers in `transfer.js` | No |
| API tests | Jest + Supertest | `tests/api` | Every server route: login, sessions, categories, entries, import, export | No |
| End-to-end (E2E) tests | Playwright | `tests/e2e` | The real app in a real browser: logging in, adding and editing entries, categories, import and export downloads, and the phone layout | Yes |

Unit and API tests run in about a second or two. E2E tests are slower (roughly a minute), because they start the app and drive a browser.

## 1. One-time setup

You need Node.js 18 or newer.

```bash
npm install                      # installs the app and all test tools
npx playwright install chromium  # downloads the browser used by the E2E tests
```

On Linux you may also need the browser's system libraries: `npx playwright install --with-deps chromium`.

## 2. Running the tests

| Command | What it does |
| --- | --- |
| `npm test` | Runs all Jest tests (unit and API) |
| `npm run test:unit` | Only the unit tests |
| `npm run test:api` | Only the API tests |
| `npm run test:coverage` | Jest tests plus a coverage report in `coverage/` (open `coverage/lcov-report/index.html`) |
| `npm run test:e2e` | Runs the browser tests (desktop Chrome and a Pixel 5 phone) |
| `npm run test:e2e:headed` | Same, but you can watch the browser |
| `npm run test:e2e:ui` | Opens Playwright's interactive UI: pick tests, step through them, see each action |
| `npm run test:e2e:report` | Opens the HTML report from the last E2E run |
| `npm run test:all` | Jest tests, then the E2E tests |

You do not need to start the app yourself. Every test file creates its own private copy of the app and its own empty database, so the tests never touch your real `passwords.db`.

### Run just one test

```bash
npx jest tests/api/entries.test.js                  # one file
npx jest -t "refuses a blank title"                 # tests whose name matches
npx playwright test auth.spec.js                    # one E2E file
npx playwright test -g "changing the login"         # E2E tests whose name matches
npx playwright test auth.spec.js --project=chromium # one file, desktop only
npx playwright test --debug                         # step through with the Playwright inspector
```

### Other browsers

By default the E2E tests use Chromium (the engine behind Chrome and Edge). To also cover Firefox and Safari's engine (WebKit, including an iPhone 13 layout):

```bash
npx playwright install firefox webkit
ALL_BROWSERS=1 npm run test:e2e          # macOS / Linux
$env:ALL_BROWSERS=1; npm run test:e2e     # Windows PowerShell
```

To run the desktop tests in the real Microsoft Edge (it must be installed on your computer): `E2E_EDGE=1 npm run test:e2e`.

## 3. What is covered

**Unit tests** (`tests/unit/transfer.test.js`): CSV quoting and escaping; plain-text layout; header aliases such as *Name*, *Login* and *Website*; comma, semicolon and tab separators; byte-order marks and Windows line endings; multi-line notes; format detection; export-then-import round trips; and both sample files in `tests/fixtures`.

**API tests** (`tests/api`):

- `auth.test.js`: first-run account setup and its validation, login and logout, cookie flags (`HttpOnly`, `SameSite=Strict`), page redirects, every protected route returning 401, changing the password (other sessions are ended).
- `lockout.test.js`: five wrong passwords lock the login, even for the right password.
- `categories.test.js`: list with counts, create, rename, duplicate names (any letter case), delete keeps entries as *Uncategorized*.
- `entries.test.js`: create, trimming and defaults, validation, sorting, category filter, search in every field, update, delete, and text that looks like HTML or SQL.
- `transfer.test.js`: CSV and text export (file names, headers, quoting, byte-order mark), import (new categories, duplicates, default category, error messages), and full export-delete-import round trips.

**E2E tests** (`tests/e2e`):

- `auth.spec.js`: first-run screen, validation messages, logging in and out, the wrong password, closed pages and API, changing the login password.
- `entries.spec.js`: add, edit, delete (with the confirm prompt), Show/Hide and Copy, required title, password generator, search, HTML shown as plain text, unsafe links not clickable.
- `categories.spec.js`: create, duplicate error, filter, rename, delete.
- `import-export.spec.js`: importing the sample CSV and text files, pasted data, error messages, and downloading CSV and text exports.
- `mobile.spec.js` (phone projects only): no sideways scrolling, swipeable category chips, floating *Add entry* button, bottom-sheet dialogs, 16px form fields, tap-sized buttons, long values wrapping.

## 4. How the tests are built

```text
tests/
  setup-env.js              sets DB_PATH=:memory: before every Jest file
  fixtures/                 sample-import.csv and sample-import.txt
  unit/transfer.test.js
  api/
    helpers.js              starts the app, creates the account, returns a logged-in agent
    auth.test.js  lockout.test.js  categories.test.js  entries.test.js  transfer.test.js
  e2e/
    server.js               starts a private app on a free port with a temporary database
    fixtures.js             `useServer()`: one private app per spec file
    helpers.js              signIn, openVault, addEntry, card, sidebarItem
    auth.spec.js  entries.spec.js  categories.spec.js  import-export.spec.js  mobile.spec.js
jest.config.js              Jest settings
playwright.config.js        Playwright settings and browser projects
```

Why the tests are isolated:

- `server.js` exports the Express `app` and only starts listening when run with `node server.js`. Jest files `require` it and talk to it with Supertest, with no network port involved.
- `DB_PATH` chooses the database file. Jest uses `:memory:`, and Playwright uses a temporary file that is deleted afterwards.
- Jest gives each test file its own copy of the server code, so every API file starts with an empty database and a fresh login lock-out counter.
- Each Playwright file starts its own server (`useServer()` in `tests/e2e/fixtures.js`), so files can run in parallel without sharing data.
- Inside a file, tests run in order and share their data. A later test may rely on an earlier one (for example, "edits an entry" uses the entry added by the first test). If an early test fails, the later ones in that file stop, so fix the first failure first.

### Writing a new test

An API test:

```js
const { startApp, stopApp, loggedInAgent } = require('./helpers');

let agent;
beforeAll(async () => { await startApp(); agent = await loggedInAgent(); });
afterAll(stopApp);

test('creates an entry', async () => {
  const res = await agent.post('/api/entries').send({ title: 'Test' });
  expect(res.status).toBe(201);
  expect(res.body.title).toBe('Test');
});
```

An E2E test:

```js
const { test, expect, useServer, openVault, addEntry, card } = require('./fixtures');

useServer();                       // a private app with a login account already created

test('adds an entry', async ({ page }) => {
  await openVault(page);           // signs in through the API and opens the vault
  await addEntry(page, { title: 'Test', username: 'me' });
  await expect(card(page, 'Test')).toBeVisible();
});
```

Tips: prefer the element ids already in the app (`#addEntryBtn`, `#fTitle`), and use `await expect(locator)...`, which waits and retries by itself. Avoid fixed sleeps.

## 5. Troubleshooting

| Problem | Fix |
| --- | --- |
| `Cannot find module 'supertest'` or `'jest'` | Run `npm install` |
| `Executable doesn't exist` or `browserType.launch` in Playwright | Run `npx playwright install chromium` |
| Browser fails to start on Linux or in Docker | Run `npx playwright install --with-deps chromium` |
| `The app did not start` in an E2E test | The message includes the server's own output. Common causes: missing packages (run `npm install`), or `sqlite3` failed to build |
| Jest prints "did not exit one second after the test run" | A test file forgot `afterAll(stopApp)` |
| API test fails with 429 (too many attempts) | Too many wrong passwords in one test file. The lock-out starts at 5, so keep failed logins in a file below that, except in `lockout.test.js` |
| E2E tests fail only on the first run | The browser may still be downloading or a firewall blocks a random local port. Re-run once |
| Need to see what happened in a failed E2E test | Open `npm run test:e2e:report`. It has screenshots, and a trace when a test was retried. Or re-run with `--headed` or `--debug` |
| Tests time out on a slow computer | Raise `timeout` in `playwright.config.js` or `testTimeout` in `jest.config.js` |

## 6. Running the tests automatically (GitHub Actions)

Save this as `.github/workflows/tests.yml` to run everything on each push:

```yaml
name: tests
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npx playwright install --with-deps chromium
      - run: npm test
      - run: npm run test:e2e
      - uses: actions/upload-artifact@v4
        if: failure()
        with:
          name: playwright-report
          path: playwright-report/
```

Commit `package-lock.json` (created by `npm install`) so that `npm ci` works.
