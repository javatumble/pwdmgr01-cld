const { test, expect, useServer, CREDS, signIn, openVault } = require('./fixtures');

// The tests share one database and depend on each other (the account is created in test 3),
// so they run in order and stop at the first failure.
test.describe.configure({ mode: 'serial' });
useServer({ account: false }); // empty database: the first visit is the "first run"

const NEW_PASSWORD = 'An0ther-pw-123';

async function fillLogin(page, { username, password }) {
  await page.locator('#aUser').fill(username);
  await page.locator('#aPass').fill(password);
}

test('the first visit goes to the login page and offers to create an account', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('#authSubtitle')).toContainText('Create the username and password');
  await expect(page.locator('#confirmRow')).toBeVisible();
  await expect(page.locator('#authSubmit')).toHaveText('Create account');
});

test('account creation rejects a short or mismatched password', async ({ page }) => {
  await page.goto('/login');

  await fillLogin(page, { username: 'tester', password: 'short' });
  await page.locator('#aPass2').fill('short');
  await page.locator('#authSubmit').click();
  await expect(page.locator('#authError')).toContainText('at least 8 characters');

  await page.locator('#aPass').fill('password-one');
  await page.locator('#aPass2').fill('password-two');
  await page.locator('#authSubmit').click();
  await expect(page.locator('#authError')).toHaveText('The passwords do not match.');
  await expect(page).toHaveURL(/\/login$/);
});

test('creating the account opens the vault with the starter categories', async ({ page }) => {
  await page.goto('/login');
  await fillLogin(page, CREDS);
  await page.locator('#aPass2').fill(CREDS.password);
  await page.locator('#authSubmit').click();

  await expect(page).toHaveURL(/\/$/);
  const sidebar = page.locator('#categoryList');
  for (const name of ['All entries', 'Banks', 'Emails', 'Home Utilities', 'Internet Services', 'Shopping', 'Social Media']) {
    await expect(sidebar).toContainText(name);
  }
});

test('logging out returns to a plain login form', async ({ page }) => {
  await openVault(page);
  await page.locator('#logoutBtn').click();

  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('#authSubtitle')).toHaveText('Log in to open your vault.');
  await expect(page.locator('#confirmRow')).toBeHidden();
  await expect(page.locator('#authSubmit')).toHaveText('Log in');
});

test('a wrong password shows an error and stays on the login page', async ({ page }) => {
  await page.goto('/login');
  await fillLogin(page, { username: CREDS.username, password: 'not-my-password' });
  await page.locator('#authSubmit').click();

  await expect(page.locator('#authError')).toHaveText('Invalid username or password.');
  await expect(page).toHaveURL(/\/login$/);
});

test('the right password opens the vault', async ({ page }) => {
  await page.goto('/login');
  await fillLogin(page, CREDS);
  await page.locator('#authSubmit').click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('#categoryList')).toContainText('All entries');
});

test('the vault page and the API are closed to visitors who are not logged in', async ({ page, request }) => {
  // `request` is a separate client with no cookies.
  const api = await request.get('/api/entries');
  expect(api.status()).toBe(401);

  const home = await request.get('/', { maxRedirects: 0 });
  expect(home.status()).toBe(302);
  expect(home.headers().location).toBe('/login');

  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
});

test('a logged-in visitor is sent from the login page to the vault', async ({ page }) => {
  await signIn(page);
  await page.goto('/login');
  await expect(page).toHaveURL(/\/$/);
});

test('changing the login password: validation, then the new password works and the old one does not', async ({ page }) => {
  await openVault(page);
  await page.locator('#changePwBtn').click();
  await expect(page.locator('#pwDialog')).toBeVisible();

  // The two new passwords differ.
  await page.locator('#pCurrent').fill(CREDS.password);
  await page.locator('#pNew').fill(NEW_PASSWORD);
  await page.locator('#pConfirm').fill('something-different');
  await page.locator('#pwForm button[type="submit"]').click();
  await expect(page.locator('#pwError')).toHaveText('The new passwords do not match.');

  // The current password is wrong.
  await page.locator('#pCurrent').fill('wrong-current');
  await page.locator('#pConfirm').fill(NEW_PASSWORD);
  await page.locator('#pwForm button[type="submit"]').click();
  await expect(page.locator('#pwError')).toHaveText('The current password is incorrect.');

  // Success.
  await page.locator('#pCurrent').fill(CREDS.password);
  await page.locator('#pwForm button[type="submit"]').click();
  await expect(page.locator('#toast')).toHaveText('Login password changed');
  await expect(page.locator('#pwDialog')).toBeHidden();

  // The old password no longer works; the new one does.
  await page.locator('#logoutBtn').click();
  await expect(page).toHaveURL(/\/login$/);

  await fillLogin(page, CREDS);
  await page.locator('#authSubmit').click();
  await expect(page.locator('#authError')).toHaveText('Invalid username or password.');

  await fillLogin(page, { username: CREDS.username, password: NEW_PASSWORD });
  await page.locator('#authSubmit').click();
  await expect(page).toHaveURL(/\/$/);
});
