import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { after, afterEach, before, describe, test } from 'node:test';
import { expect } from 'expect';
import { env } from '../src/config/env.js';
import { Monitor } from '../src/models/Monitor.js';
import { runMonitor } from '../src/services/monitorRunner.js';
import { readCertificateExpiry, refreshCertificate } from '../src/services/sslCheck.js';
import { useTestDb } from './helpers.js';

useTestDb();

const DAY = 24 * 60 * 60 * 1000;
const VALID_DAYS = 10;

/** Makes a throwaway certificate, so no private key is stored in the repository. */
function createCertificate() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'pulsewatch-cert-'));
  const keyFile = path.join(dir, 'key.pem');
  const certFile = path.join(dir, 'cert.pem');
  try {
    execFileSync(
      'openssl',
      [
        ...['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=localhost'],
        ...['-days', `${VALID_DAYS}`, '-keyout', keyFile, '-out', certFile],
      ],
      { stdio: 'ignore' },
    );
    return { key: readFileSync(keyFile), cert: readFileSync(certFile) };
  } finally {
    rmSync(dir, { recursive: true });
  }
}

describe('certificate expiry', () => {
  let server;
  let url;

  before(async () => {
    server = https.createServer(createCertificate(), (_req, res) => res.end('ok'));
    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    url = `https://127.0.0.1:${server.address().port}/`;
  });

  after(() => {
    server.close();
    server.closeAllConnections();
  });

  afterEach(() => {
    env.blockPrivateTargets = false;
  });

  const expectTenDays = (date) => {
    const days = (date.getTime() - Date.now()) / DAY;
    expect(Math.round(days)).toBe(VALID_DAYS);
  };

  test('reads the expiry date', async () => {
    expectTenDays(await readCertificateExpiry(url));
  });

  test('a check stores it, even when the certificate itself is not trusted', async () => {
    const monitor = await Monitor.create({ name: 'Local', url });
    const result = await runMonitor(monitor);
    expect(result).toMatchObject({ ok: false, error: 'The SSL certificate is self-signed' });
    expectTenDays((await Monitor.findById(monitor.id)).sslExpiresAt);
  });

  test('is read once a day, unless forced', async () => {
    const monitor = await Monitor.create({ name: 'Local', url, sslCheckedAt: new Date() });
    await refreshCertificate(monitor);
    expect((await Monitor.findById(monitor.id)).sslExpiresAt).toBeUndefined();
    await refreshCertificate(monitor, { force: true });
    expectTenDays((await Monitor.findById(monitor.id)).sslExpiresAt);
  });

  test('an unreachable site is tried again at the next check', async () => {
    const monitor = await Monitor.create({ name: 'Gone', url: 'https://127.0.0.1:1/' });
    await refreshCertificate(monitor);
    expect((await Monitor.findById(monitor.id)).sslCheckedAt).toBeUndefined();
  });

  test('respects BLOCK_PRIVATE_TARGETS', async () => {
    env.blockPrivateTargets = true;
    const viaHostname = url.replace('127.0.0.1', 'localhost');
    await expect(readCertificateExpiry(viaHostname)).rejects.toThrow(/Private network/);
    expect(() => readCertificateExpiry(url)).toThrow(/Private network/);
  });
});
