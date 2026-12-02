// Starts a private copy of the app for a test file, and stops it afterwards.
const { spawn } = require('node:child_process');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.resolve(__dirname, '..', '..');

// Ask the operating system for a port nobody is using.
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

async function waitUntilReady(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch (err) {
      lastError = err;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw lastError || new Error(`Timed out waiting for ${url}`);
}

async function startServer() {
  const port = await freePort();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-e2e-'));

  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DB_PATH: path.join(folder, 'test.db') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });

  const url = `http://127.0.0.1:${port}`;
  try {
    await waitUntilReady(`${url}/api/auth/status`);
  } catch (err) {
    child.kill();
    fs.rmSync(folder, { recursive: true, force: true });
    throw new Error(`The app did not start (${err.message}).\n--- server output ---\n${output}`);
  }

  return {
    url,
    async stop() {
      if (child.exitCode === null) {
        await new Promise((resolve) => {
          child.once('exit', resolve);
          child.kill();
        });
      }
      fs.rmSync(folder, { recursive: true, force: true });
    },
  };
}

module.exports = { startServer };
