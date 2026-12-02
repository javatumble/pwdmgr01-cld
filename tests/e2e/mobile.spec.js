// Runs only in the phone projects (see playwright.config.js): Pixel 5 in Chrome, and iPhone 13
// in WebKit when ALL_BROWSERS=1.
const { test, expect, useServer, openVault, addEntry, card } = require('./fixtures');

test.describe.configure({ mode: 'serial' });
useServer();

const hasSideScroll = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

test('the login page fits the screen', async ({ page }) => {
  await page.goto('/login');
  await expect(page.locator('.auth-card')).toBeVisible();
  expect(await hasSideScroll(page)).toBe(false);
});

test('the vault page fits the screen', async ({ page }) => {
  await openVault(page);
  expect(await hasSideScroll(page)).toBe(false);
});

test('categories are a swipeable row of chips above the entries', async ({ page }) => {
  await openVault(page);
  const styles = await page.locator('#categoryList').evaluate((el) => {
    const s = getComputedStyle(el);
    return { direction: s.flexDirection, overflowX: s.overflowX };
  });
  expect(styles).toEqual({ direction: 'row', overflowX: 'auto' });

  const list = await page.locator('#categoryList').boundingBox();
  const entries = await page.locator('#entries').boundingBox();
  expect(list.y).toBeLessThan(entries.y);
});

test('the Add entry button floats inside the screen', async ({ page }) => {
  await openVault(page);
  const button = page.locator('#addEntryBtn');
  expect(await button.evaluate((el) => getComputedStyle(el).position)).toBe('fixed');

  const box = await button.boundingBox();
  const { width, height } = page.viewportSize();
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
  expect(box.y).toBeGreaterThan(height / 2); // in the lower half, within thumb reach
});

test('the entry dialog is a sheet docked to the bottom of the screen', async ({ page }) => {
  await openVault(page);
  await page.locator('#addEntryBtn').tap();
  await expect(page.locator('#entryDialog')).toBeVisible();

  const box = await page.locator('#entryDialog').boundingBox();
  const { width, height } = page.viewportSize();
  expect(box.width).toBeGreaterThanOrEqual(width - 1);
  expect(Math.abs(box.y + box.height - height)).toBeLessThan(3);
});

test('form fields use 16px text so iPhones do not zoom in', async ({ page }) => {
  await openVault(page);
  await page.locator('#addEntryBtn').tap();
  for (const id of ['#fTitle', '#fUrl', '#fUsername', '#fPassword', '#fNotes']) {
    const size = await page.locator(id).evaluate((el) => getComputedStyle(el).fontSize);
    expect(size, id).toBe('16px');
  }
});

test('buttons are big enough to tap', async ({ page }) => {
  await openVault(page);
  for (const id of ['#importBtn', '#exportBtn', '#logoutBtn']) {
    const box = await page.locator(id).boundingBox();
    expect(box.height, id).toBeGreaterThanOrEqual(40);
  }
});

test('adds an entry from a phone', async ({ page }) => {
  await openVault(page);
  await addEntry(page, { title: 'Phone entry', category: 'Banks', username: 'thumbs', password: 'tap-tap-1' });

  const entry = card(page, 'Phone entry');
  await expect(entry).toBeVisible();
  await expect(entry).toContainText('thumbs');

  // Labels sit above values: the fields grid has a single column.
  const columns = await entry.locator('.fields').evaluate((el) => getComputedStyle(el).gridTemplateColumns);
  expect(columns.trim()).not.toContain(' ');
});

test('very long URLs and usernames wrap instead of widening the page', async ({ page }) => {
  await openVault(page);
  await addEntry(page, {
    title: 'Long values',
    url: `https://example.com/${'a'.repeat(200)}`,
    username: 'u'.repeat(150),
  });
  await expect(card(page, 'Long values')).toBeVisible();
  expect(await hasSideScroll(page)).toBe(false);
});
