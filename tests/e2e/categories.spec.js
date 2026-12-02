const { test, expect, useServer, openVault, addEntry, card, sidebarItem } = require('./fixtures');

test.describe.configure({ mode: 'serial' });
useServer();

test.beforeEach(async ({ page }) => {
  await openVault(page);
});

test('shows the six starter categories, each empty', async ({ page }) => {
  for (const name of ['Banks', 'Emails', 'Home Utilities', 'Internet Services', 'Shopping', 'Social Media']) {
    await expect(sidebarItem(page, name).locator('.cat-count')).toHaveText('0');
  }
  await expect(page.locator('.empty-state')).toContainText('No entries yet');
});

test('creates a category and selects it', async ({ page }) => {
  await page.locator('#addCategoryBtn').click();
  await expect(page.locator('#categoryDialogTitle')).toHaveText('New category');
  await page.locator('#fCategoryName').fill('Pets');
  await page.locator('#categoryForm button[type="submit"]').click();

  await expect(page.locator('#categoryDialog')).toBeHidden();
  await expect(page.locator('#listTitle')).toHaveText('Pets');
  await expect(sidebarItem(page, 'Pets')).toHaveClass(/active/);
  await expect(page.getByRole('button', { name: 'Rename' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete category' })).toBeVisible();
});

test('refuses a duplicate category name, ignoring case', async ({ page }) => {
  await page.locator('#addCategoryBtn').click();
  await page.locator('#fCategoryName').fill('pets');
  await page.locator('#categoryForm button[type="submit"]').click();

  await expect(page.locator('#categoryError')).toHaveText('That category already exists.');
  await expect(page.locator('#categoryDialog')).toBeVisible();
  await page.locator('#cancelCategory').click();
});

test('a new entry starts in the selected category', async ({ page }) => {
  await sidebarItem(page, 'Pets').click();
  await page.locator('#addEntryBtn').click();
  await expect(page.locator('#fCategory option:checked')).toHaveText('Pets');
  await page.locator('#cancelEntry').click();

  await addEntry(page, { title: 'Fido vet' });
  await expect(card(page, 'Fido vet').locator('.entry-cat')).toHaveText('Pets');
  await expect(sidebarItem(page, 'Pets').locator('.cat-count')).toHaveText('1');
});

test('clicking a category shows only its entries', async ({ page }) => {
  await addEntry(page, { title: 'Ally Bank', category: 'Banks' });

  await sidebarItem(page, 'Banks').click();
  await expect(page.locator('#listTitle')).toHaveText('Banks');
  await expect(page.locator('.entry')).toHaveCount(1);
  await expect(card(page, 'Ally Bank')).toBeVisible();

  await sidebarItem(page, 'Pets').click();
  await expect(page.locator('.entry')).toHaveCount(1);
  await expect(card(page, 'Fido vet')).toBeVisible();

  await sidebarItem(page, 'All entries').click();
  await expect(page.locator('.entry')).toHaveCount(2);
});

test('renames a category', async ({ page }) => {
  await sidebarItem(page, 'Pets').click();
  await page.getByRole('button', { name: 'Rename' }).click();
  await expect(page.locator('#categoryDialogTitle')).toHaveText('Rename category');
  await expect(page.locator('#fCategoryName')).toHaveValue('Pets');

  await page.locator('#fCategoryName').fill('Animals');
  await page.locator('#categoryForm button[type="submit"]').click();

  await expect(page.locator('#listTitle')).toHaveText('Animals');
  await expect(card(page, 'Fido vet').locator('.entry-cat')).toHaveText('Animals');
  await expect(sidebarItem(page, 'Pets')).toHaveCount(0);
});

test('deleting a category keeps its entries as Uncategorized', async ({ page }) => {
  await sidebarItem(page, 'Animals').click();

  page.once('dialog', (dialog) => {
    expect(dialog.message()).toContain('will be kept as Uncategorized');
    dialog.accept();
  });
  await page.getByRole('button', { name: 'Delete category' }).click();

  await expect(page.locator('#listTitle')).toHaveText('All entries');
  await expect(sidebarItem(page, 'Animals')).toHaveCount(0);
  await expect(sidebarItem(page, 'Uncategorized').locator('.cat-count')).toHaveText('1');

  await expect(card(page, 'Fido vet')).toBeVisible();
  await expect(card(page, 'Fido vet').locator('.entry-cat')).toHaveCount(0);

  await sidebarItem(page, 'Uncategorized').click();
  await expect(page.locator('.entry')).toHaveCount(1);
});
