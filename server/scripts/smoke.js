/**
 * Starts the app the way production does and checks the basics.
 * Needs a build first: npm run build && npm run smoke
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { findFreePort, spawnServer, waitUntilReady } from './productionServer.js';

const PORT = await findFreePort();
const URL_BASE = `http://127.0.0.1:${PORT}`;

if (!existsSync(new URL('../../client/dist/index.html', import.meta.url))) {
  console.error('There is no client build yet. Run: npm run build');
  process.exit(1);
}

const mongo = await MongoMemoryServer.create();
const settings = {
  PORT: String(PORT),
  MONGO_URI: mongo.getUri('smoke'),
  JWT_SECRET: randomBytes(48).toString('hex'),
};

try {
  const insecure = spawnServer({ ...settings, JWT_SECRET: '' });
  assert.notEqual(await insecure.exited, 0);
  assert.match(insecure.getOutput(), /JWT_SECRET is required/);
  console.log('ok  refuses to start without JWT_SECRET');

  const server = spawnServer(settings);
  await waitUntilReady(URL_BASE, server);
  console.log('ok  starts and reports healthy');

  for (const path of ['/', '/monitors/some-id', '/status/demo']) {
    const page = await fetch(`${URL_BASE}${path}`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<div id="root">/);
  }
  console.log('ok  serves the React app on every route');

  const missing = await fetch(`${URL_BASE}/api/nope`);
  assert.equal(missing.status, 404);
  assert.ok((await missing.json()).error);
  console.log('ok  unknown API routes answer with a JSON 404');

  const registered = await fetch(`${URL_BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Smoke', email: 'smoke@example.com', password: 'smoke-password' }),
  });
  assert.equal(registered.status, 201);
  const { token } = await registered.json();
  const dashboard = await fetch(`${URL_BASE}/api/dashboard`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(dashboard.status, 200);
  console.log('ok  creates the first account and opens the dashboard');

  assert.equal(await server.stop(), 0);
  console.log('ok  shuts down cleanly');
} finally {
  await mongo.stop();
}
