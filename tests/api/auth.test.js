const { app, request, CREDS, startApp, stopApp, loginAgent } = require('./helpers');

// The tests in this file run in order and share one in-memory database.
// The login lock-out (5 wrong passwords) is tested separately in lockout.test.js,
// so keep the number of failed logins in this file below five.

beforeAll(startApp);
afterAll(stopApp);

const protectedRoutes = [
  ['get', '/api/categories'],
  ['post', '/api/categories'],
  ['put', '/api/categories/1'],
  ['delete', '/api/categories/1'],
  ['get', '/api/entries'],
  ['post', '/api/entries'],
  ['put', '/api/entries/1'],
  ['delete', '/api/entries/1'],
  ['get', '/api/export'],
  ['post', '/api/import'],
  ['post', '/api/auth/change-password'],
];

describe('before an account exists', () => {
  test('status says nothing is configured', async () => {
    const res = await request(app).get('/api/auth/status');
    expect(res.status).toBe(200);
    expect(res.body.configured).toBe(false);
    expect(res.body.authenticated).toBe(false);
  });

  test('login is refused', async () => {
    const res = await request(app).post('/api/auth/login').send(CREDS);
    expect(res.status).toBe(409);
  });

  test.each(protectedRoutes)('%s %s requires a login', async (method, url) => {
    const req = request(app)[method](url);
    if (method !== 'get') req.send({});
    const res = await req;
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'Please log in.' });
  });

  test('the vault page redirects to the login page', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/login');
  });

  test('/index.html redirects too', async () => {
    const res = await request(app).get('/index.html');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/login');
  });

  test('the login page is public', async () => {
    const res = await request(app).get('/login');
    expect(res.status).toBe(200);
    expect(res.text).toContain('authForm');
  });
});

describe('account setup', () => {
  test('requires a username', async () => {
    const res = await request(app).post('/api/auth/setup').send({ username: '   ', password: 'longenough1' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/username/i);
  });

  test('rejects a short password', async () => {
    const res = await request(app).post('/api/auth/setup').send({ username: 'admin', password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/at least 8 characters/);
  });

  test('rejects a missing password', async () => {
    const res = await request(app).post('/api/auth/setup').send({ username: 'admin' });
    expect(res.status).toBe(400);
  });

  test('creates the account and signs in with a secure cookie', async () => {
    const res = await request(app).post('/api/auth/setup').send(CREDS);
    expect(res.status).toBe(201);
    const cookie = res.headers['set-cookie'][0];
    expect(cookie).toMatch(/^vault_sid=[0-9a-f]{64};/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('Max-Age=604800');
  });

  test('cannot be run a second time', async () => {
    const res = await request(app).post('/api/auth/setup').send({ username: 'hacker', password: 'another-password' });
    expect(res.status).toBe(403);
  });

  test('status now says configured', async () => {
    const res = await request(app).get('/api/auth/status');
    expect(res.body.configured).toBe(true);
    expect(res.body.authenticated).toBe(false);
  });
});

describe('logging in and out', () => {
  test('a wrong password is refused with a generic message', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: CREDS.username, password: 'wrong-password' });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Invalid username or password.');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  test('a wrong username gets the same message as a wrong password', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: 'nobody', password: CREDS.password });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Invalid username or password.');
  });

  test('the right credentials open a session', async () => {
    const agent = await loginAgent();
    const status = await agent.get('/api/auth/status');
    expect(status.body).toEqual({ configured: true, authenticated: true, username: CREDS.username });
    expect((await agent.get('/api/entries')).status).toBe(200);
  });

  test('the username is not case sensitive', async () => {
    const agent = await loginAgent({ username: CREDS.username.toUpperCase(), password: CREDS.password });
    expect((await agent.get('/api/categories')).status).toBe(200);
  });

  test('logging out ends the session', async () => {
    const agent = await loginAgent();
    const out = await agent.post('/api/auth/logout');
    expect(out.status).toBe(200);
    expect(out.headers['set-cookie'][0]).toContain('Max-Age=0');
    expect((await agent.get('/api/entries')).status).toBe(401);
  });

  test('a made-up session cookie is not accepted', async () => {
    const res = await request(app).get('/api/entries').set('Cookie', 'vault_sid=' + 'a'.repeat(64));
    expect(res.status).toBe(401);
  });
});

describe('pages for logged-in users', () => {
  test('the vault page is served and never cached', async () => {
    const agent = await loginAgent();
    const res = await agent.get('/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('<title>Password Manager</title>');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  test('the login page sends logged-in users to the vault', async () => {
    const agent = await loginAgent();
    const res = await agent.get('/login');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/');
  });

  test('stylesheets and scripts are served without a login', async () => {
    expect((await request(app).get('/style.css')).status).toBe(200);
    expect((await request(app).get('/login.js')).status).toBe(200);
  });
});

describe('changing the login password', () => {
  const NEW_PASSWORD = 'a brand new password';

  test('needs the correct current password', async () => {
    const agent = await loginAgent();
    const res = await agent.post('/api/auth/change-password').send({ current_password: 'nope', new_password: NEW_PASSWORD });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/current password is incorrect/);
  });

  test('needs a new password of at least 8 characters', async () => {
    const agent = await loginAgent();
    const res = await agent.post('/api/auth/change-password').send({ current_password: CREDS.password, new_password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/at least 8 characters/);
  });

  test('replaces the password, keeps this session and ends the others', async () => {
    const thisSession = await loginAgent();
    const otherSession = await loginAgent();

    const res = await thisSession.post('/api/auth/change-password').send({ current_password: CREDS.password, new_password: NEW_PASSWORD });
    expect(res.status).toBe(200);

    expect((await thisSession.get('/api/entries')).status).toBe(200);
    expect((await otherSession.get('/api/entries')).status).toBe(401);

    const oldLogin = await request(app).post('/api/auth/login').send(CREDS);
    expect(oldLogin.status).toBe(401);
    const newLogin = await request(app).post('/api/auth/login').send({ username: CREDS.username, password: NEW_PASSWORD });
    expect(newLogin.status).toBe(200);
  });
});
