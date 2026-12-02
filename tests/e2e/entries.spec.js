const { test, expect, useServer, openVault, addEntry, card, sidebarItem } = require('./fixtures');

// Tests build on each other (an entry added in test 1 is used by later tests).
test.describe.configure({ mode: 'serial' });
useServer();

test.beforeEach(async ({ page }) => {
  await openVault(page);
});

test('adds an entry and shows it with its category, link and notes', async ({ page }) => {
  await addEntry(page, {
    title: 'Chase Bank', category: 'Banks', url: 'https://chase.example.com',
    username: 'jdoe', password: 'S3cret!pw', notes: 'Main account',
  });

  const chase = card(page, 'Chase Bank');
  await expect(chase).toBeVisible();
  await expect(chase.locator('.entry-cat')).toHaveText('Banks');
  await expect(chase).toContainText('jdoe');
  await expect(chase).toContainText('Main account');
  await expect(page.locator('#toast')).toHaveText('Entry added');
  await expect(sidebarItem(page, 'Banks').locator('.cat-count')).toHaveText('1');

  const link = chase.locator('a.entry-url');
  await expect(link).toHaveText('https://chase.example.com');
  await expect(link).toHaveAttribute('href', 'https://chase.example.com/');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
});

test('the saved entry is still there after reloading the page', async ({ page }) => {
  await page.reload();
  await expect(card(page, 'Chase Bank')).toBeVisible();
});

test('keeps the password hidden until Show is clicked', async ({ page }) => {
  const chase = card(page, 'Chase Bank');
  const password = chase.locator('.field-text').nth(1);

  await expect(password).toHaveText('••••••••••');
  await chase.getByRole('button', { name: 'Show' }).click();
  await expect(password).toHaveText('S3cret!pw');
  await chase.getByRole('button', { name: 'Hide' }).click();
  await expect(password).toHaveText('••••••••••');
});

test('the copy buttons confirm with a message', async ({ page }) => {
  const chase = card(page, 'Chase Bank');
  await chase.getByRole('button', { name: 'Copy' }).first().click();
  await expect(page.locator('#toast')).toHaveText('Username copied');
  await chase.getByRole('button', { name: 'Copy' }).nth(1).click();
  await expect(page.locator('#toast')).toHaveText('Password copied');
});

test('will not save an entry without a title', async ({ page }) => {
  await page.locator('#addEntryBtn').click();
  await page.locator('#entryForm button[type="submit"]').click();

  await expect(page.locator('#entryDialog')).toBeVisible();
  const missing = await page.locator('#fTitle').evaluate((input) => input.validity.valueMissing);
  expect(missing).toBe(true);
  await page.locator('#cancelEntry').click();
  await expect(page.locator('#entryDialog')).toBeHidden();
});

test('the password generator fills in a 16-character password and reveals it', async ({ page }) => {
  await page.locator('#addEntryBtn').click();
  await page.locator('#genPw').click();

  await expect(page.locator('#fPassword')).toHaveAttribute('type', 'text');
  const generated = await page.locator('#fPassword').inputValue();
  expect(generated).toHaveLength(16);
  await page.locator('#cancelEntry').click();
});

test('edits an entry', async ({ page }) => {
  await card(page, 'Chase Bank').getByRole('button', { name: 'Edit' }).click();
  await expect(page.locator('#entryDialogTitle')).toHaveText('Edit entry');
  await expect(page.locator('#fTitle')).toHaveValue('Chase Bank');
  await expect(page.locator('#fUsername')).toHaveValue('jdoe');

  await page.locator('#fTitle').fill('Chase Bank (checking)');
  await page.locator('#fUsername').fill('jane.doe');
  await page.locator('#entryForm button[type="submit"]').click();

  await expect(page.locator('#toast')).toHaveText('Entry updated');
  const updated = card(page, 'Chase Bank (checking)');
  await expect(updated).toContainText('jane.doe');
  await expect(card(page, 'jdoe')).toHaveCount(0);
});

test('searches by title, username, URL and notes', async ({ page }) => {
  await addEntry(page, { title: 'Netflix', category: 'Shopping', username: 'streamer', notes: 'family plan' });
  const search = page.locator('#search');

  await search.fill('netf');
  await expect(page.locator('.entry')).toHaveCount(1);
  await expect(card(page, 'Netflix')).toBeVisible();

  await search.fill('jane.doe');
  await expect(page.locator('.entry')).toHaveCount(1);
  await expect(card(page, 'Chase Bank (checking)')).toBeVisible();

  await search.fill('FAMILY');
  await expect(card(page, 'Netflix')).toBeVisible();

  await search.fill('no-such-entry-anywhere');
  await expect(page.locator('.empty-state')).toHaveText('No entries match your search.');

  await search.fill('');
  await expect(page.locator('.entry')).toHaveCount(2);
});

test('shows HTML in a title as plain text', async ({ page }) => {
  await addEntry(page, { title: '<b>bold</b> title' });
  const heading = page.locator('.entry-title', { hasText: 'bold' });
  await expect(heading).toContainText('<b>bold</b> title');
  await expect(heading.locator('b')).toHaveCount(0);
});

test('does not turn an unsafe URL into a link', async ({ page }) => {
  await addEntry(page, { title: 'Sketchy', url: 'javascript:alert(1)' });
  const sketchy = card(page, 'Sketchy');
  await expect(sketchy.locator('span.entry-url')).toHaveText('javascript:alert(1)');
  await expect(sketchy.locator('a.entry-url')).toHaveCount(0);
});

test('deleting asks first; cancelling keeps the entry, confirming removes it', async ({ page }) => {
  const netflix = card(page, 'Netflix');

  page.once('dialog', (dialog) => {
    expect(dialog.message()).toContain('Delete "Netflix"?');
    dialog.dismiss();
  });
  await netflix.getByRole('button', { name: 'Delete' }).click();
  await expect(netflix).toBeVisible();

  page.once('dialog', (dialog) => dialog.accept());
  await netflix.getByRole('button', { name: 'Delete' }).click();
  await expect(netflix).toHaveCount(0);
  await expect(page.locator('#toast')).toHaveText('Entry deleted');
});
