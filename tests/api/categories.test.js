const { startApp, stopApp, loggedInAgent } = require('./helpers');

let agent;

beforeAll(async () => {
  await startApp();
  agent = await loggedInAgent();
});
afterAll(stopApp);

const listCategories = async () => (await agent.get('/api/categories')).body;
const findCategory = async (name) => (await listCategories()).categories.find((c) => c.name === name);

describe('GET /api/categories', () => {
  test('returns the six starter categories in alphabetical order with zero counts', async () => {
    const res = await agent.get('/api/categories');
    expect(res.status).toBe(200);
    expect(res.body.categories.map((c) => c.name)).toEqual([
      'Banks', 'Emails', 'Home Utilities', 'Internet Services', 'Shopping', 'Social Media',
    ]);
    expect(res.body.categories.every((c) => c.count === 0)).toBe(true);
    expect(res.body.uncategorized).toBe(0);
  });

  test('counts the entries in each category and the uncategorized ones', async () => {
    const banks = await findCategory('Banks');
    await agent.post('/api/entries').send({ title: 'Count A', category_id: banks.id });
    await agent.post('/api/entries').send({ title: 'Count B', category_id: banks.id });
    await agent.post('/api/entries').send({ title: 'Count C' });

    const data = await listCategories();
    expect(data.categories.find((c) => c.name === 'Banks').count).toBe(2);
    expect(data.uncategorized).toBe(1);
  });
});

describe('POST /api/categories', () => {
  test('creates a category', async () => {
    const res = await agent.post('/api/categories').send({ name: 'Pets' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: expect.any(Number), name: 'Pets' });
    expect(await findCategory('Pets')).toBeTruthy();
  });

  test('trims the name', async () => {
    const res = await agent.post('/api/categories').send({ name: '   Travel   ' });
    expect(res.status).toBe(201);
    expect(res.body.name).toBe('Travel');
  });

  test('requires a name', async () => {
    for (const body of [{}, { name: '' }, { name: '    ' }]) {
      const res = await agent.post('/api/categories').send(body);
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Category name is required.');
    }
  });

  test('refuses a duplicate name, ignoring case', async () => {
    const res = await agent.post('/api/categories').send({ name: 'pets' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('That category already exists.');
  });
});

describe('PUT /api/categories/:id', () => {
  test('renames a category', async () => {
    const { id } = await findCategory('Travel');
    const res = await agent.put(`/api/categories/${id}`).send({ name: 'Trips' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id, name: 'Trips' });
    expect(await findCategory('Travel')).toBeUndefined();
    expect(await findCategory('Trips')).toBeTruthy();
  });

  test('refuses a name that is already used', async () => {
    const { id } = await findCategory('Trips');
    const res = await agent.put(`/api/categories/${id}`).send({ name: 'Banks' });
    expect(res.status).toBe(409);
  });

  test('requires a name', async () => {
    const { id } = await findCategory('Trips');
    const res = await agent.put(`/api/categories/${id}`).send({ name: ' ' });
    expect(res.status).toBe(400);
  });

  test('answers 404 for a category that does not exist', async () => {
    const res = await agent.put('/api/categories/99999').send({ name: 'Ghost' });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Category not found.');
  });
});

describe('DELETE /api/categories/:id', () => {
  test('removes the category but keeps its entries as uncategorized', async () => {
    const created = await agent.post('/api/categories').send({ name: 'Temporary' });
    const entry = await agent.post('/api/entries').send({ title: 'Survivor', category_id: created.body.id });
    expect(entry.body.category_id).toBe(created.body.id);

    const res = await agent.delete(`/api/categories/${created.body.id}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(await findCategory('Temporary')).toBeUndefined();

    const survivors = (await agent.get('/api/entries?category=none')).body.filter((e) => e.title === 'Survivor');
    expect(survivors).toHaveLength(1);
    expect(survivors[0].category_id).toBeNull();
    expect(survivors[0].category_name).toBeNull();
  });

  test('answers 404 for a category that does not exist', async () => {
    const res = await agent.delete('/api/categories/99999');
    expect(res.status).toBe(404);
  });
});
