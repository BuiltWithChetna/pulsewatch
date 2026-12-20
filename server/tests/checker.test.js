import { after, afterEach, before, describe, test } from 'node:test';
import { expect } from 'expect';
import { env } from '../src/config/env.js';
import { Monitor } from '../src/models/Monitor.js';
import { runCheck } from '../src/services/checker.js';
import { isPrivateAddress } from '../src/utils/outbound.js';
import { startServer } from './helpers.js';

let target;
let otherSite;
let received;

before(async () => {
  otherSite = await startServer((req, res) => {
    received = req.headers;
    res.end('other site');
  });
  target = await startServer((req, res) => {
    received = req.headers;
    const routes = {
      '/ok': () => res.end('all systems normal'),
      '/error': () => res.writeHead(500).end(),
      '/slow': () => setTimeout(() => res.end(), 3000).unref(),
      '/moved': () => res.writeHead(301, { location: '/ok' }).end(),
      '/away': () => res.writeHead(302, { location: otherSite.url }).end(),
      '/loop': () => res.writeHead(302, { location: '/loop' }).end(),
      '/hangup': () => req.socket.destroy(),
    };
    routes[req.url]();
  });
});

after(async () => {
  await target.close();
  await otherSite.close();
});

afterEach(() => {
  env.blockPrivateTargets = false;
});

// The checker only reads the monitor, so these are never saved.
const check = (path, fields = {}) =>
  runCheck(new Monitor({ name: 'Test', url: `${target.url}${path}`, timeoutMs: 1000, ...fields }));

describe('checker', () => {
  test('a 200 is ok and its latency is measured', async () => {
    const result = await check('/ok');
    expect(result).toMatchObject({ ok: true, statusCode: 200, error: null });
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    expect(result.at).toBeInstanceOf(Date);
  });

  test('an unexpected status fails', async () => {
    const result = await check('/error');
    expect(result).toMatchObject({
      ok: false,
      statusCode: 500,
      error: 'Got status 500, expected 200-299',
    });
  });

  test('a slow response times out', async () => {
    const result = await check('/slow', { timeoutMs: 100 });
    expect(result).toMatchObject({ ok: false, statusCode: null, error: 'Timed out' });
  });

  test('the keyword must be in the body', async () => {
    expect((await check('/ok', { keyword: 'systems normal' })).ok).toBe(true);
    const missing = await check('/ok', { keyword: 'goodbye' });
    expect(missing).toMatchObject({ ok: false, statusCode: 200 });
    expect(missing.error).toContain('goodbye');
  });

  test('network failures become readable messages', async () => {
    expect((await check('/hangup')).error).toBe('The connection was closed unexpectedly');
    const refused = await runCheck(new Monitor({ name: 'x', url: 'http://127.0.0.1:1/' }));
    expect(refused.ok).toBe(false);
  });

  test('sends the configured headers', async () => {
    await check('/ok', { headers: [{ name: 'X-Api-Key', value: 'secret' }] });
    expect(received['x-api-key']).toBe('secret');
  });
});

describe('redirects', () => {
  test('are followed, unless the redirect itself is expected', async () => {
    expect((await check('/moved')).statusCode).toBe(200);
    const expected = await check('/moved', { expectedStatus: { min: 301, max: 301 } });
    expect(expected).toMatchObject({ ok: true, statusCode: 301 });
  });

  test('do not leak headers to another site', async () => {
    const result = await check('/away', { headers: [{ name: 'X-Api-Key', value: 'secret' }] });
    expect(result.ok).toBe(true);
    expect(received['x-api-key']).toBeUndefined();
  });

  test('stop after a few hops', async () => {
    expect((await check('/loop')).error).toBe('Too many redirects');
  });
});

describe('BLOCK_PRIVATE_TARGETS', () => {
  test('recognises private addresses in every notation', () => {
    const blocked = ['127.0.0.1', '10.1.2.3', '192.168.1.1', '169.254.169.254', '::1', 'fd00::1'];
    const mapped = ['::ffff:127.0.0.1', '::ffff:a00:1'];
    for (const address of [...blocked, ...mapped]) {
      expect([address, isPrivateAddress(address)]).toEqual([address, true]);
    }
    for (const address of ['8.8.8.8', '1.1.1.1', '2606:4700::1111']) {
      expect([address, isPrivateAddress(address)]).toEqual([address, false]);
    }
  });

  test('blocks an address, and a hostname that resolves to one', async () => {
    env.blockPrivateTargets = true;
    const { port } = new URL(target.url);
    for (const host of ['127.0.0.1', 'localhost', '2130706433', '[::1]']) {
      const result = await runCheck(new Monitor({ name: 'x', url: `http://${host}:${port}/ok` }));
      expect([host, result.ok, result.error]).toEqual([
        host,
        false,
        'Private network addresses are blocked on this server',
      ]);
    }
  });
});
