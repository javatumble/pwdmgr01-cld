// Jest runs the unit and API tests. Browser tests live in tests/e2e and are run by Playwright.
module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/unit/**/*.test.js', '<rootDir>/tests/api/**/*.test.js'],
  setupFiles: ['<rootDir>/tests/setup-env.js'],
  testTimeout: 15000,
  collectCoverageFrom: ['server.js', 'transfer.js'],
  coverageDirectory: 'coverage',
};
