const { expect } = require('@playwright/test');

const CREDS = { username: 'tester', password: 'Sup3r-secret-pw' };

// Create the login account directly through the API (skips the "first run" screen).
async function createAccount(baseURL, creds = CREDS) {
  const res = await fetch(`${baseURL}/api/auth/setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(creds),
  });
  if (res.status !== 201) throw new Error(`Account setup failed: ${res.status} ${await res.text()}`);
}

// Log in without touching the UI. page.request shares cookies with the page, so the
// next page.goto() is already signed in.
async function signIn(page, creds = CREDS) {
  const res = await page.request.post('/api/auth/login', { data: creds });
  expect(res.ok()).toBeTruthy();
}

// Sign in and open the vault page.
async function openVault(page, creds = CREDS) {
  await signIn(page, creds);
  await page.goto('/');
  await expect(page.locator('#categoryList')).toContainText('All entries');
}

// Fill in and save the "Add entry" dialog.
async function addEntry(page, { title, category, url = '', username = '', password = '', notes = '' }) {
  await page.locator('#addEntryBtn').click();
  await expect(page.locator('#entryDialog')).toBeVisible();
  await page.locator('#fTitle').fill(title);
  if (category) await page.locator('#fCategory').selectOption({ label: category });
  await page.locator('#fUrl').fill(url);
  await page.locator('#fUsername').fill(username);
  await page.locator('#fPassword').fill(password);
  await page.locator('#fNotes').fill(notes);
  await page.locator('#entryForm button[type="submit"]').click();
  await expect(page.locator('#entryDialog')).toBeHidden();
}

// The card for an entry, found by its title.
const card = (page, title) => page.locator('.entry').filter({ hasText: title });

// A sidebar item (a category or "All entries"), found by its name.
const sidebarItem = (page, name) => page.locator('#categoryList .cat-item', { hasText: name });

module.exports = { CREDS, createAccount, signIn, openVault, addEntry, card, sidebarItem };
