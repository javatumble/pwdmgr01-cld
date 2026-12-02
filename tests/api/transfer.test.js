const { startApp, stopApp, loggedInAgent } = require('./helpers');

let agent;
let banksId;
let shoppingId;

// Collects the response as raw bytes so the byte-order mark can be checked.
const binary = (res, callback) => {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
};

const plain = (e) => [e.category_name ?? null, e.title, e.url, e.username, e.password, e.notes];
const everyEntry = async () => (await agent.get('/api/entries')).body;

beforeAll(async () => {
  await startApp();
  agent = await loggedInAgent();
  const { categories } = (await agent.get('/api/categories')).body;
  banksId = categories.find((c) => c.name === 'Banks').id;
  shoppingId = categories.find((c) => c.name === 'Shopping').id;
});
afterAll(stopApp);

describe('GET /api/export', () => {
  beforeAll(async () => {
    const emailsId = (await agent.get('/api/categories')).body.categories.find((c) => c.name === 'Emails').id;
    await agent.post('/api/entries').send({
      category_id: banksId, title: 'Chase, Inc', url: 'https://chase.com', username: 'me@x.com',
      password: 'p"a,ss', notes: 'line1\nline2',
    });
    await agent.post('/api/entries').send({ category_id: emailsId, title: 'Gmail', username: 'a', password: 'b' });
    await agent.post('/api/entries').send({ title: 'Misc', password: 'zzz' });
  });

  test('downloads all categories as CSV, grouped by category', async () => {
    const res = await agent.get('/api/export?format=csv&category=all');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="passwords-all-categories-\d{4}-\d{2}-\d{2}\.csv"$/);

    const csv = res.text.replace(/^﻿/, '');
    expect(csv.startsWith('Category,Title,URL,Username,Password,Notes\r\n')).toBe(true);
    expect(csv).toContain('"Chase, Inc"');
    expect(csv).toContain('"p""a,ss"');
    expect(csv.indexOf('Banks,')).toBeLessThan(csv.indexOf('Emails,'));
    expect(csv.indexOf('Emails,')).toBeLessThan(csv.indexOf('Uncategorized,'));
  });

  test('puts a byte-order mark at the start of the CSV so Excel reads it as UTF-8', async () => {
    const res = await agent.get('/api/export?format=csv').buffer(true).parse(binary);
    expect([...res.body.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });

  test('defaults to CSV for an unknown format', async () => {
    const res = await agent.get('/api/export?format=pdf');
    expect(res.headers['content-type']).toMatch(/text\/csv/);
  });

  test('downloads one category as plain text', async () => {
    const res = await agent.get(`/api/export?format=txt&category=${banksId}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/plain/);
    expect(res.headers['content-disposition']).toMatch(/filename="passwords-banks-\d{4}-\d{2}-\d{2}\.txt"/);
    expect(res.text.startsWith('=== Banks ===')).toBe(true);
    expect(res.text).toContain('Title: Chase, Inc');
    expect(res.text).not.toContain('Gmail');
  });

  test('downloads only the uncategorized entries', async () => {
    const res = await agent.get('/api/export?format=txt&category=none');
    expect(res.headers['content-disposition']).toMatch(/passwords-uncategorized-/);
    expect(res.text).toContain('=== Uncategorized ===');
    expect(res.text).toContain('Title: Misc');
    expect(res.text).not.toContain('Chase');
  });

  test('answers 404 for a category that does not exist', async () => {
    const res = await agent.get('/api/export?category=99999');
    expect(res.status).toBe(404);
  });
});

describe('POST /api/import', () => {
  const csv = [
    'Category,Title,URL,Username,Password,Notes',
    'Travel,Airline,https://air.example.com,u1,p1,',
    'banks,Credit Union,,u2,p2,a note',
  ].join('\n');

  const importData = (body) => agent.post('/api/import').send(body);

  test('imports CSV, creating missing categories and matching existing ones ignoring case', async () => {
    const res = await importData({ content: csv });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ added: 2, skipped: 0, newCategories: 1, format: 'csv' });

    const entries = await everyEntry();
    expect(entries.find((e) => e.title === 'Airline').category_name).toBe('Travel');
    expect(entries.find((e) => e.title === 'Credit Union').category_name).toBe('Banks');
  });

  test('skips entries that already exist', async () => {
    const res = await importData({ content: csv });
    expect(res.body).toMatchObject({ added: 0, skipped: 2, newCategories: 0 });
  });

  test('imports duplicates when skipping is turned off', async () => {
    const res = await importData({ content: csv, skip_duplicates: false });
    expect(res.body).toMatchObject({ added: 2, skipped: 0 });
    expect((await everyEntry()).filter((e) => e.title === 'Airline')).toHaveLength(2);
  });

  test('imports plain text and detects the format by itself', async () => {
    const text = '=== Pets ===\n\nTitle: Vet\nUsername: pat\nPassword: x:y\nNotes: first\n  second\n';
    const res = await importData({ content: text });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ added: 1, newCategories: 1, format: 'txt' });
    const vet = (await everyEntry()).find((e) => e.title === 'Vet');
    expect(vet).toMatchObject({ category_name: 'Pets', username: 'pat', password: 'x:y', notes: 'first\nsecond' });
  });

  test('puts entries without a category into the chosen default category', async () => {
    const res = await importData({ content: 'Title,Username,Password\nSolo,s,pw', default_category_id: shoppingId });
    expect(res.body.added).toBe(1);
    expect((await everyEntry()).find((e) => e.title === 'Solo').category_name).toBe('Shopping');
  });

  test('uses the URL as the title when there is no title', async () => {
    const res = await importData({ content: 'URL,Password\nhttps://untitled.example.com,pw' });
    expect(res.body.added).toBe(1);
    expect((await everyEntry()).some((e) => e.title === 'https://untitled.example.com')).toBe(true);
  });

  test('maps the category name "Uncategorized" to no category', async () => {
    const res = await importData({ content: 'Category,Title\nUncategorized,Orphan' });
    expect(res.body.newCategories).toBe(0);
    expect((await everyEntry()).find((e) => e.title === 'Orphan').category_id).toBeNull();
  });

  test('skips rows that have no title, URL or username', async () => {
    const res = await importData({ content: 'Title,Password,Notes\n,pw,only a note' });
    expect(res.body).toMatchObject({ added: 0, skipped: 1 });
  });

  test('refuses empty or missing data', async () => {
    for (const content of ['', '   \n  ', undefined, 42]) {
      const res = await importData({ content });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('There is no data to import.');
    }
  });

  test('explains a CSV without a header row', async () => {
    const res = await importData({ content: 'a,b\n1,2' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/header row/);
  });

  test('explains when no entries were found', async () => {
    const res = await importData({ content: '=== Empty ===\n' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/No entries were found/);
  });

  test('honours an explicit format instead of guessing', async () => {
    const res = await importData({ content: csv, format: 'txt' });
    expect(res.status).toBe(400);
  });
});

describe('export followed by import', () => {
  test.each(['csv', 'txt'])('restores every entry exactly from a %s export', async (format) => {
    const before = (await everyEntry()).map(plain).sort();
    expect(before.length).toBeGreaterThan(3);

    const exported = await agent.get(`/api/export?format=${format}&category=all`);
    expect(exported.status).toBe(200);

    for (const entry of await everyEntry()) await agent.delete(`/api/entries/${entry.id}`);
    expect(await everyEntry()).toEqual([]);

    // Duplicates were created on purpose earlier in this file, so do not skip them here.
    const imported = await agent.post('/api/import').send({ content: exported.text, format, skip_duplicates: false });
    expect(imported.status).toBe(200);
    expect(imported.body.added).toBe(before.length);

    expect((await everyEntry()).map(plain).sort()).toEqual(before);
  });
});
