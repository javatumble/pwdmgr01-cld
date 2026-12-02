// Runs before every Jest test file. Each file gets its own module registry, so every
// file that requires server.js also gets its own empty in-memory database.
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
