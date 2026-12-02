// Playwright runs the browser (end-to-end) tests in tests/e2e.
//
// There is no `webServer` entry on purpose: every spec file starts its own copy of the app
// on a free port with its own temporary database (see tests/e2e/server.js), so the files
// cannot disturb each other and can run in parallel.
const { defineConfig, devices } = require('@playwright/test');

const notMobile = /mobile\.spec\.js/;
const onlyMobile = /mobile\.spec\.js/;

const projects = [
  { name: 'chromium', testIgnore: notMobile, use: { ...devices['Desktop Chrome'] } },
  { name: 'mobile-chrome', testMatch: onlyMobile, use: { ...devices['Pixel 5'] } },
];

// ALL_BROWSERS=1 also runs Firefox and Safari's engine (WebKit), on desktop and iPhone.
if (process.env.ALL_BROWSERS) {
  projects.push(
    { name: 'firefox', testIgnore: notMobile, use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', testIgnore: notMobile, use: { ...devices['Desktop Safari'] } },
    { name: 'mobile-safari', testMatch: onlyMobile, use: { ...devices['iPhone 13'] } },
  );
}

// E2E_EDGE=1 runs the desktop tests in Microsoft Edge (Edge must be installed on this computer).
if (process.env.E2E_EDGE) {
  projects.push({ name: 'edge', testIgnore: notMobile, use: { ...devices['Desktop Edge'], channel: 'msedge' } });
}

module.exports = defineConfig({
  testDir: './tests/e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects,
});
