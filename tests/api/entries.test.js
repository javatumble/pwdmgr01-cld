const { startApp, stopApp, loggedInAgent } = require('./helpers');

let agent;
let banksId;
let emailsId;

beforeAll(async () => {
  await startApp();
  agent = await loggedInAgent();
  const { categories } = (await agent.get('/api/categories')).body;
  banksId = categories.find((c) => c.name === 'Banks').id;
  emailsId = categories.find((c) => c.name === 'Emails').id;
});
afterAll(stopApp);

describe('POST /api/entries', () => {
  test('creates an entry and returns it', async () => {
    const res = await agent.post('/api/entries').send({
      category_id: banksId, title: 'Chase', url: 'https://chase.com',
      username: 'jdoe', password: 'S3cret!', notes: 'Main account',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      id: expect.any(Number), category_id: banksId, title: 'Chase', url: 'https://chase.com',
      username: 'jdoe', password: 'S3cret!', notes: 'Main account',
    });
    expect(res.body.created_at).toBeTruthy();
  });

  test('trims title, URL and username but keeps the password exactly as typed', async () => {
    const res = await agent.post('/api/entries').send({
      title: '  Spaced  ', url: '  example.com  ', username: '  me  ', password: '  keep my spaces  ',
    });
    expect(res.status).toBe(201);
    expect(res.body.title).toBe('Spaced');
    expect(res.body.url).toBe('example.com');
    expect(res.body.username).toBe('me');
    expect(res.body.password).toBe('  keep my spaces  ');
  });

  test('only the title is required; other fields default to empty', async () => {
    const res = await agent.post('/api/entries').send({ title: 'Bare minimum' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ url: '', username: '', password: '', notes: '', category_id: null });
  });

  test('refuses a missing or blank title', async () => {
    for (const body of [{}, { title: '' }, { title: '   ' }, { username: 'no title' }]) {
      const res = await agent.post('/api/entries').send(body);
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Title is required.');
    }
  });

  test('stores text that looks like HTML or SQL as plain text', async () => {
    const title = `<script>alert(1)</script>'); DROP TABLE entries; --`;
    const res = await agent.post('/api/entries').send({ title });
    expect(res.status).toBe(201);
    expect(res.body.title).toBe(title);
    expect((await agent.get('/api/entries')).status).toBe(200);
  });
});

describe('GET /api/entries', () => {
  beforeAll(async () => {
    await agent.post('/api/entries').send({ title: 'banana', category_id: emailsId, username: 'monkey', notes: 'yellow fruit' });
    await agent.post('/api/entries').send({ title: 'Apple', category_id: emailsId, url: 'https://apple.example.com' });
    await agent.post('/api/entries').send({ title: 'cherry', category_id: banksId });
  });

  test('includes the category name', async () => {
    const res = await agent.get('/api/entries');
    expect(res.status).toBe(200);
    const apple = res.body.find((e) => e.title === 'Apple');
    expect(apple.category_name).toBe('Emails');
  });

  test('sorts by title, ignoring case', async () => {
    const titles = (await agent.get('/api/entries')).body.map((e) => e.title).filter((t) => ['Apple', 'banana', 'cherry'].includes(t));
    expect(titles).toEqual(['Apple', 'banana', 'cherry']);
  });

  test('filters by category id', async () => {
    const titles = (await agent.get(`/api/entries?category=${emailsId}`)).body.map((e) => e.title);
    expect(titles).toContain('Apple');
    expect(titles).toContain('banana');
    expect(titles).not.toContain('cherry');
  });

  test('filters to entries without a category', async () => {
    const entries = (await agent.get('/api/entries?category=none')).body;
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.every((e) => e.category_id === null)).toBe(true);
  });

  test.each([
    ['title', 'APPL', 'Apple'],
    ['URL', 'apple.example', 'Apple'],
    ['username', 'monkey', 'banana'],
    ['notes', 'yellow', 'banana'],
  ])('searches the %s', async (_field, query, expectedTitle) => {
    const titles = (await agent.get(`/api/entries?q=${encodeURIComponent(query)}`)).body.map((e) => e.title);
    expect(titles).toEqual([expectedTitle]);
  });

  test('combines a category filter with a search', async () => {
    const res = await agent.get(`/api/entries?category=${banksId}&q=${encodeURIComponent('apple')}`);
    expect(res.body).toEqual([]);
  });

  test('treats search text as text, not as SQL', async () => {
    const res = await agent.get(`/api/entries?q=${encodeURIComponent("'; DROP TABLE entries; --")}`);
    expect(res.status).toBe(200);
    expect((await agent.get('/api/entries')).body.length).toBeGreaterThan(0);
  });
});

describe('PUT /api/entries/:id', () => {
  let id;

  beforeAll(async () => {
    id = (await agent.post('/api/entries').send({ title: 'Before', username: 'old', password: 'old', category_id: banksId })).body.id;
  });

  test('updates every field', async () => {
    const res = await agent.put(`/api/entries/${id}`).send({
      title: 'After', url: 'https://after.example.com', username: 'new', password: 'new!', notes: 'changed', category_id: emailsId,
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id, title: 'After', url: 'https://after.example.com', username: 'new', password: 'new!', notes: 'changed', category_id: emailsId,
    });
  });

  test('can move an entry to "no category"', async () => {
    const res = await agent.put(`/api/entries/${id}`).send({ title: 'After', category_id: null });
    expect(res.status).toBe(200);
    expect(res.body.category_id).toBeNull();
  });

  test('refuses a blank title', async () => {
    const res = await agent.put(`/api/entries/${id}`).send({ title: '  ' });
    expect(res.status).toBe(400);
  });

  test('answers 404 for an entry that does not exist', async () => {
    const res = await agent.put('/api/entries/99999').send({ title: 'Ghost' });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Entry not found.');
  });
});

describe('DELETE /api/entries/:id', () => {
  test('deletes an entry once', async () => {
    const { id } = (await agent.post('/api/entries').send({ title: 'Delete me' })).body;

    const first = await agent.delete(`/api/entries/${id}`);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ ok: true });

    const titles = (await agent.get('/api/entries')).body.map((e) => e.title);
    expect(titles).not.toContain('Delete me');

    const second = await agent.delete(`/api/entries/${id}`);
    expect(second.status).toBe(404);
  });
});
