const fs = require('node:fs');
const path = require('node:path');
const { test, expect, useServer, openVault, card, sidebarItem } = require('./fixtures');

const FIXTURES = path.join(__dirname, '..', 'fixtures');

// Imports come first and export tests read what they created, so the order matters.
test.describe.configure({ mode: 'serial' });
useServer();

test.beforeEach(async ({ page }) => {
  await openVault(page);
});

async function openImport(page) {
  await page.locator('#importBtn').click();
  await expect(page.locator('#importDialog')).toBeVisible();
}

const submitImport = (page) => page.locator('#importForm button[type="submit"]').click();

// Opens the export dialog, downloads a file and returns its name and text.
async function exportFile(page, { scope, format }) {
  await page.locator('#exportBtn').click();
  await expect(page.locator('#exportDialog')).toBeVisible();
  await page.locator('#xScope').selectOption(scope);
  await page.locator('#xFormat').selectOption(format);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#exportForm button[type="submit"]').click(),
  ]);
  const content = fs.readFileSync(await download.path(), 'utf8');
  return { name: download.suggestedFilename(), content };
}

test('imports the sample CSV file', async ({ page }) => {
  await openImport(page);
  await page.locator('#iFile').setInputFiles(path.join(FIXTURES, 'sample-import.csv'));
  await expect(page.locator('#iText')).toHaveValue(/First National Bank/);
  await expect(page.locator('#iFormat')).toHaveValue('csv');
  await submitImport(page);

  await expect(page.locator('#toast')).toHaveText('Imported 15 entries, created 1 category');
  await expect(sidebarItem(page, 'All entries').locator('.cat-count')).toHaveText('15');
  await expect(sidebarItem(page, 'Banks').locator('.cat-count')).toHaveText('3');
  await expect(sidebarItem(page, 'Entertainment').locator('.cat-count')).toHaveText('2');
});

test('importing the same CSV again skips every entry', async ({ page }) => {
  await openImport(page);
  await page.locator('#iFile').setInputFiles(path.join(FIXTURES, 'sample-import.csv'));
  await expect(page.locator('#iText')).toHaveValue(/First National Bank/);
  await submitImport(page);

  await expect(page.locator('#toast')).toHaveText('Imported 0 entries, skipped 15');
  await expect(sidebarItem(page, 'All entries').locator('.cat-count')).toHaveText('15');
});

test('the sample plain-text file holds the same entries, so all are skipped', async ({ page }) => {
  await openImport(page);
  await page.locator('#iFile').setInputFiles(path.join(FIXTURES, 'sample-import.txt'));
  await expect(page.locator('#iText')).toHaveValue(/=== Banks ===/);
  await expect(page.locator('#iFormat')).toHaveValue('auto');
  await submitImport(page);

  await expect(page.locator('#toast')).toHaveText('Imported 0 entries, skipped 15');
});

test('imports pasted CSV text', async ({ page }) => {
  await openImport(page);
  await page.locator('#iText').fill('Title,Username,Password\nPasted entry,pat,pw123');
  await submitImport(page);

  await expect(page.locator('#toast')).toHaveText('Imported 1 entry');
  await expect(card(page, 'Pasted entry')).toBeVisible();
});

test('puts entries without a category into the chosen default category', async ({ page }) => {
  await openImport(page);
  await page.locator('#iText').fill('Title\nBought online');
  await page.locator('#iCategory').selectOption({ label: 'Shopping' });
  await submitImport(page);

  await expect(card(page, 'Bought online').locator('.entry-cat')).toHaveText('Shopping');
});

test('imports pasted plain text with a category heading', async ({ page }) => {
  await openImport(page);
  await page.locator('#iText').fill('=== Travel ===\n\nTitle: Airline\nUsername: flyer\nPassword: a:b\nNotes: window seat\n  aisle if possible');
  await submitImport(page);

  await expect(page.locator('#toast')).toHaveText('Imported 1 entry, created 1 category');
  await sidebarItem(page, 'Travel').click();
  const airline = card(page, 'Airline');
  await expect(airline).toContainText('flyer');
  await expect(airline).toContainText('window seat');
  await expect(airline).toContainText('aisle if possible');
});

test('explains data it cannot read, and keeps the dialog open', async ({ page }) => {
  await openImport(page);
  await page.locator('#iText').fill('a,b\n1,2');
  await submitImport(page);

  await expect(page.locator('#importMsg')).toContainText('header row');
  await expect(page.locator('#importDialog')).toBeVisible();
});

test('asks for data when the dialog is empty', async ({ page }) => {
  await openImport(page);
  await submitImport(page);
  await expect(page.locator('#importMsg')).toHaveText('Choose a file or paste some data first.');
});

test('exports every category as CSV', async ({ page }) => {
  const { name, content } = await exportFile(page, { scope: 'all', format: 'csv' });

  expect(name).toMatch(/^passwords-all-categories-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = content.replace(/^﻿/, '');
  expect(csv.startsWith('Category,Title,URL,Username,Password,Notes')).toBe(true);
  expect(csv).toContain('Banks,First National Bank,https://www.firstnational.example.com,john.doe@example.com');
  expect(csv).toContain('Entertainment,Netflix');
});

test('exports a single category as plain text', async ({ page }) => {
  const { name, content } = await exportFile(page, { scope: { label: 'Banks (3)' }, format: 'txt' });

  expect(name).toMatch(/^passwords-banks-\d{4}-\d{2}-\d{2}\.txt$/);
  expect(content.startsWith('=== Banks ===')).toBe(true);
  expect(content).toContain('Title: Visa Credit Card');
  expect(content).not.toContain('Netflix');
});
