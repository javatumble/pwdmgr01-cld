const { app, request, CREDS, startApp, stopApp, loggedInAgent } = require('./helpers');

beforeAll(async () => {
  await startApp();
  await loggedInAgent(); // creates the account
});
afterAll(stopApp);

test('five wrong passwords lock the login, even for the right password', async () => {
  const wrong = { username: CREDS.username, password: 'not the password' };

  for (let attempt = 1; attempt <= 5; attempt++) {
    const res = await request(app).post('/api/auth/login').send(wrong);
    expect(res.status).toBe(401);
  }

  const locked = await request(app).post('/api/auth/login').send(wrong);
  expect(locked.status).toBe(429);
  expect(locked.body.error).toMatch(/Too many failed attempts\. Try again in 1[45] minutes?\./);

  const rightPassword = await request(app).post('/api/auth/login').send(CREDS);
  expect(rightPassword.status).toBe(429);
});
