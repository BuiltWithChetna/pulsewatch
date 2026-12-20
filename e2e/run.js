/**
 * Goes through the main workflows in a real Chrome window, against the built app
 * and a temporary database, and saves the screenshots for the README.
 *
 *   npm run e2e
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { chromium } from 'playwright-core';
import { DEMO_ADMIN, DEMO_PASSWORD, addDemoData } from '../server/scripts/demoData.js';
import { startDemoTarget } from '../server/scripts/demoTarget.js';
import {
  findFreePort,
  spawnServer,
  waitUntilReady,
} from '../server/scripts/productionServer.js';
import { connectDb, disconnectDb } from '../server/src/config/db.js';

const APP_PORT = await findFreePort();
const APP_URL = `http://127.0.0.1:${APP_PORT}`;
const SCREENSHOTS = fileURLToPath(new URL('../docs/screenshots/', import.meta.url));
const DESKTOP = { width: 1280, height: 860 };
const PHONE = { width: 390, height: 844 };

const mongo = await MongoMemoryServer.create();
const browser = await chromium.launch({
  channel: 'chrome',
  // Everything runs on this computer. Looking for a proxy made the first page time out.
  args: ['--no-proxy-server'],
});
const problems = [];
let server;

async function startApp(database) {
  server = spawnServer({
    PORT: String(APP_PORT),
    MONGO_URI: mongo.getUri(database),
    JWT_SECRET: randomBytes(48).toString('hex'),
  });
  await waitUntilReady(APP_URL, server);
}

/** Opens a page in a fresh browser profile and watches it for errors. */
async function openPage(options = {}) {
  const context = await browser.newContext({
    baseURL: APP_URL,
    viewport: DESKTOP,
    colorScheme: 'light',
    ...options,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('requestfailed', (request) => {
    // Polling requests are cancelled when the test moves to another page.
    const reason = request.failure().errorText;
    if (reason !== 'net::ERR_ABORTED') problems.push(`Request: ${request.url()} ${reason}`);
  });
  page.on('pageerror', (error) => problems.push(`Page error: ${error.message}`));
  page.on('console', (message) => {
    // Chrome logs every 4xx response. The 400 is provoked on purpose below.
    const expected = message.text().includes('status of 400');
    if (message.type() === 'error' && !expected) problems.push(`Console: ${message.text()}`);
  });
  return page;
}

async function assertNoSidewaysScroll(page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.ok(overflow <= 0, `${page.url()} is ${overflow}px too wide`);
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
const link = (page, name) => page.getByRole('link', { name, exact: true });

/** The status next to the title of the monitor page. */
const expectStatus = (page, status) =>
  page.locator('.page-header .status', { hasText: status }).waitFor();

async function testWorkflows() {
  let healthy = true;
  const alerts = [];
  const target = http.createServer(async (req, res) => {
    if (req.url === '/hook') {
      let body = '';
      for await (const chunk of req) body += chunk;
      alerts.push(JSON.parse(body).event);
    }
    res.writeHead(healthy || req.url === '/hook' ? 200 : 500).end('hello');
  });
  target.listen(0, '127.0.0.1');
  await once(target, 'listening');
  const targetUrl = `http://127.0.0.1:${target.address().port}`;

  await startApp('workflows');
  const page = await openPage();

  // First-time setup
  await page.goto('/');
  await page.getByRole('heading', { name: 'Create the admin account' }).waitFor();
  await page.getByLabel('Name').fill('Ada');
  await page.getByLabel('Email').fill('ada@example.com');
  await page.getByLabel('Password').fill('a-long-password');
  await button(page, 'Create account').click();
  await page.getByRole('heading', { name: 'Nothing is being watched yet' }).waitFor();
  console.log('ok  first-time setup');

  // A channel, with a test message
  await link(page, 'Channels').click();
  await page.getByLabel('Name').fill('Team hook');
  await page.getByLabel('Type').selectOption('webhook');
  await page.getByLabel('Webhook address').fill(`${targetUrl}/hook`);
  await button(page, 'Add channel').click();
  await button(page, 'Send test').click();
  await page.getByText('Test message delivered.').waitFor();
  assert.deepEqual(alerts, ['test']);
  console.log('ok  add and test a channel');

  // A monitor, with a mistake first
  await link(page, 'Monitors').click();
  await link(page, 'Add monitor').click();
  await page.getByLabel('Address').fill(targetUrl);
  await page.getByLabel('Team hook').check();
  await button(page, 'Add monitor').click();
  await page.getByText('Enter a name').waitFor();
  await page.getByLabel('Name', { exact: true }).fill('My site');
  await button(page, 'Add monitor').click();
  await page.getByRole('heading', { name: 'My site' }).waitFor();
  console.log('ok  add a monitor, with a validation message on the way');

  // Outage and recovery
  const checkNow = async () => {
    const answered = page.waitForResponse((response) => response.url().endsWith('/check-now'));
    await button(page, 'Check now').click();
    await answered;
    await button(page, 'Check now').waitFor();
  };
  await checkNow();
  await expectStatus(page, 'Up');
  healthy = false;
  await checkNow();
  await expectStatus(page, 'Up');
  await checkNow();
  await expectStatus(page, 'Down');
  await page.getByText(', ongoing').waitFor();
  healthy = true;
  await checkNow();
  await expectStatus(page, 'Up');
  assert.deepEqual(alerts, ['test', 'down', 'recovered']);
  console.log('ok  goes down after two failures, recovers, and alerts once for each');

  // Pause and resume
  await button(page, 'Pause').click();
  await expectStatus(page, 'Paused');
  await button(page, 'Resume').click();
  await button(page, 'Pause').waitFor();
  console.log('ok  pause and resume');

  // Status page, seen by a visitor without an account
  await link(page, 'Status pages').click();
  await link(page, 'Add status page').click();
  await page.getByLabel('Title').fill('Acme status');
  await page.getByLabel('Page address').fill('acme');
  await page.getByLabel('Add a monitor').selectOption({ label: 'My site' });
  await button(page, 'Create page').click();
  await page.getByLabel('Update title').fill('All good');
  await page.getByLabel('Message').fill('Nothing to see here.');
  await button(page, 'Post update').click();
  await page.getByText('Nothing to see here.').waitFor();

  const visitor = await openPage();
  await visitor.goto('/status/acme');
  await visitor.getByRole('heading', { name: 'Acme status' }).waitFor();
  await visitor.getByText('All good').waitFor();
  assert.ok(!(await visitor.content()).includes(targetUrl), 'The status page shows a URL');
  console.log('ok  publish a status page');

  // Signing out protects everything again
  await button(page, 'Sign out').click();
  await page.getByRole('heading', { name: 'Sign in' }).waitFor();
  await page.goto('/channels');
  await page.getByRole('heading', { name: 'Sign in' }).waitFor();
  console.log('ok  sign out');

  await server.stop();
  target.close();
  target.closeAllConnections();
}

async function signIn(page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(DEMO_ADMIN);
  await page.getByLabel('Password').fill(DEMO_PASSWORD);
  await button(page, 'Sign in').click();
  await page.getByRole('heading', { name: 'Monitors' }).waitFor();
}

async function takeScreenshots() {
  await mkdir(SCREENSHOTS, { recursive: true });
  await connectDb(mongo.getUri('demo'));
  await addDemoData();
  await disconnectDb();

  const sites = await startDemoTarget({ onAlert: () => {} });
  await startApp('demo');
  const save = (page, name, options) =>
    page.screenshot({ path: `${SCREENSHOTS}${name}.png`, ...options });

  const page = await openPage();
  await signIn(page);
  await link(page, 'Payments API').waitFor();
  await save(page, 'dashboard');

  await link(page, 'Payments API').click();
  await page.locator('.chart svg path').first().waitFor();
  await page.getByText('Got status 503').first().waitFor();
  await save(page, 'monitor', { fullPage: true });

  const pages = [
    ['/monitors/new', 'Add monitor', 'monitor-form'],
    ['/channels', 'Channels', 'channels'],
    ['/maintenance', 'Maintenance', 'maintenance'],
    ['/team', 'Team', 'team'],
    ['/status-pages', 'Status pages', 'status-pages'],
  ];
  for (const [path, heading, name] of pages) {
    await page.goto(path);
    await page.getByRole('heading', { name: heading, exact: true }).waitFor();
    await page.locator('.card').first().waitFor();
    await save(page, name, { fullPage: true });
  }

  await page.goto('/');
  await button(page, 'Dark mode').click();
  await link(page, 'Payments API').waitFor();
  await save(page, 'dashboard-dark');

  const visitor = await openPage();
  await visitor.goto('/status/demo');
  await visitor.getByRole('heading', { name: 'Demo shop status' }).waitFor();
  await save(visitor, 'status-page', { fullPage: true });

  const phone = await openPage({ viewport: PHONE });
  await signIn(phone);
  await link(phone, 'Payments API').waitFor();
  await save(phone, 'dashboard-phone');
  for (const path of ['/', '/monitors/new', '/channels', '/maintenance', '/team', '/status/demo']) {
    await phone.goto(path);
    await phone.locator('.card').first().waitFor();
    await assertNoSidewaysScroll(phone);
  }
  await phone.goto('/');
  await link(phone, 'Payments API').click();
  await phone.locator('.chart svg path').first().waitFor();
  await assertNoSidewaysScroll(phone);
  console.log('ok  demo data, dark mode and phone layout');

  await server.stop();
  sites.close();
  sites.closeAllConnections();
}

try {
  await testWorkflows();
  await takeScreenshots();
  assert.deepEqual(problems, [], 'The browser reported errors');
  console.log('ok  no errors in the browser console');
} catch (error) {
  console.error(error);
  console.error('Browser problems:', problems);
  console.error(`Last server output:\n${server?.getOutput().slice(-3000)}`);
  process.exitCode = 1;
} finally {
  await browser.close();
  await mongo.stop();
}
process.exit();
