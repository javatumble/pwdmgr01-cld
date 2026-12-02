// Shared test setup for every Playwright spec file.
//
//   const { test, expect, useServer } = require('./fixtures');
//   useServer();            // one private app + database for this file
//
// `useServer({ account: false })` starts with an empty database (first-run state).
const base = require('@playwright/test');
const { startServer } = require('./server');
const { CREDS, createAccount } = require('./helpers');

let current = null;

const test = base.test.extend({
  // Every test in the file talks to the server that useServer() started for it.
  baseURL: async ({}, use) => {
    if (!current) throw new Error('Call useServer() at the top of the spec file.');
    await use(current.url);
  },
});

function useServer({ account = true } = {}) {
  test.beforeAll(async () => {
    current = await startServer();
    if (account) await createAccount(current.url, CREDS);
  });
  test.afterAll(async () => {
    if (current) await current.stop();
    current = null;
  });
}

module.exports = { test, expect: base.expect, useServer, ...require('./helpers') };
