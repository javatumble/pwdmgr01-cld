const request = require('supertest');
const { app, initDb, db } = require('../../server');

const CREDS = { username: 'admin', password: 'correct horse battery' };

// Create the tables (and the starter categories) in the in-memory database.
const startApp = () => initDb();

// Close the database so Jest can exit cleanly.
const stopApp = () => new Promise((resolve, reject) => db.close((err) => (err ? reject(err) : resolve())));

// Create the login account and return a supertest agent that keeps the session cookie.
async function loggedInAgent() {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/setup').send(CREDS);
  expect(res.status).toBe(201);
  return agent;
}

// A fresh agent that logs in with existing credentials.
async function loginAgent(creds = CREDS) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send(creds);
  expect(res.status).toBe(200);
  return agent;
}

module.exports = { app, request, CREDS, startApp, stopApp, loggedInAgent, loginAgent };
