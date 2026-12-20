import { beforeEach, describe, test } from 'node:test';
import { expect } from 'expect';
import { CheckResult } from '../src/models/CheckResult.js';
import { DailyStat } from '../src/models/DailyStat.js';
import { Monitor } from '../src/models/Monitor.js';
import { Outage } from '../src/models/Outage.js';
import { uptimePercent } from '../src/services/stats.js';
import { DAY_MS, HOUR_MS, dayKey, lastDays } from '../src/utils/time.js';
import { api, createAdmin, useTestDb } from './helpers.js';

useTestDb();

let admin;
let monitor;
beforeEach(async () => {
  admin = await createAdmin();
  monitor = await Monitor.create({ name: 'API', url: 'https://example.com', state: 'up' });
});

const saveChecks = (checks) =>
  CheckResult.insertMany(
    checks.map(({ ago = 0, ...check }) => ({
      monitor: monitor.id,
      at: new Date(Date.now() - ago),
      ok: true,
      latencyMs: 100,
      ...check,
    })),
  );

const getStats = async (query = '') =>
  api.get(`/api/monitors/${monitor.id}/stats${query}`).set(admin.auth);

describe('dates', () => {
  test('the same moment can be a different day elsewhere', () => {
    const moment = new Date('2026-03-01T20:00:00Z');
    expect(dayKey(moment, 'UTC')).toBe('2026-03-01');
    expect(dayKey(moment, 'Asia/Kolkata')).toBe('2026-03-02');
  });

  test('a daylight saving change neither skips nor repeats a day', () => {
    // New York moved its clocks on 8 March 2026.
    const now = new Date('2026-03-10T04:30:00Z');
    expect(lastDays(4, 'America/New_York', now)).toEqual([
      '2026-03-07',
      '2026-03-08',
      '2026-03-09',
      '2026-03-10',
    ]);
  });
});

describe('uptime', () => {
  test('is null without checks, and never rounded up to 100', () => {
    expect(uptimePercent({ checks: 0, okChecks: 0 })).toBeNull();
    expect(uptimePercent({ checks: 100_000, okChecks: 99_999 })).toBe(99.99);
    expect(uptimePercent({ checks: 3, okChecks: 2 })).toBe(66.66);
    expect(uptimePercent({ checks: 5, okChecks: 5 })).toBe(100);
  });
});

describe('monitor stats', () => {
  test('averages the latency of successes and counts failures against uptime', async () => {
    await saveChecks([
      { latencyMs: 100 },
      { latencyMs: 200 },
      { latencyMs: 300 },
      { ok: false, latencyMs: 9000 },
    ]);
    const { body } = await getStats();
    expect(body).toMatchObject({ range: '24h', checks: 4, avgLatencyMs: 200 });
    expect(body.uptime['24h']).toBe(75);
    expect(body.series).toHaveLength(24);
  });

  test('puts checks in the right hour and leaves empty hours empty', async () => {
    await saveChecks([{ latencyMs: 80 }, { latencyMs: 40, ago: 3 * HOUR_MS }]);
    const { series } = (await getStats()).body;
    expect(series.at(-1)).toMatchObject({ checks: 1, avgLatencyMs: 80, uptime: 100 });
    expect(series.at(-4)).toMatchObject({ checks: 1, avgLatencyMs: 40 });
    expect(series.at(-2)).toMatchObject({ checks: 0, avgLatencyMs: null, uptime: null });
  });

  test('ignores checks made during maintenance', async () => {
    await saveChecks([{}, { ok: false, maintenance: true }]);
    expect((await getStats()).body.uptime['24h']).toBe(100);
  });

  test('7 and 30 day uptime come from the daily rollups', async () => {
    const days = lastDays(30);
    await DailyStat.insertMany([
      { monitor: monitor.id, day: days.at(-1), checks: 10, okChecks: 10 },
      { monitor: monitor.id, day: days.at(-7), checks: 10, okChecks: 5 },
      { monitor: monitor.id, day: days.at(-8), checks: 20, okChecks: 0 },
    ]);
    expect((await getStats()).body.uptime).toEqual({ '24h': null, '7d': 75, '30d': 37.5 });
  });

  test('the 30 day chart groups by day in the given time zone', async () => {
    await saveChecks([{}, { ago: 2 * DAY_MS }]);
    const tz = 'Pacific/Auckland';
    const { series } = (await getStats(`?range=30d&tz=${tz}`)).body;
    expect(series).toHaveLength(30);
    expect(series.at(-1)).toMatchObject({ t: dayKey(new Date(), tz), checks: 1 });
    expect(series.at(-2).checks).toBe(0);
  });

  test('the 7 day chart has one point per hour', async () => {
    expect((await getStats('?range=7d')).body.series).toHaveLength(168);
  });

  test('says "no data" instead of 100% for a new monitor', async () => {
    const { body } = await getStats();
    expect(body.uptime).toEqual({ '24h': null, '7d': null, '30d': null });
    expect(body.avgLatencyMs).toBeNull();
  });

  test('rejects an unknown range or time zone', async () => {
    const range = await getStats('?range=1y');
    const zone = await getStats('?tz=Mars/Base');
    expect([range.status, range.body.details[0].path]).toEqual([400, 'range']);
    expect([zone.status, zone.body.details[0].path]).toEqual([400, 'tz']);
  });
});

describe('dashboard', () => {
  test('summarises all monitors', async () => {
    const down = await Monitor.create({ name: 'Broken', url: 'https://x.example', state: 'down' });
    await Monitor.create({ name: 'Old', url: 'https://y.example', paused: true });
    await Outage.create({ monitor: down.id, startedAt: new Date(), open: true });
    await saveChecks([{ latencyMs: 50 }, { ok: false, latencyMs: null }]);

    const { body } = await api.get('/api/dashboard').set(admin.auth);
    expect(body.summary).toEqual({
      total: 3,
      up: 1,
      down: 1,
      pending: 0,
      paused: 1,
      maintenance: 0,
      avgLatencyMs: 50,
    });
    expect(body.activeOutages[0].monitor.name).toBe('Broken');

    const [apiMonitor, broken] = body.monitors;
    expect(apiMonitor).toMatchObject({ name: 'API', status: 'up', uptime24h: 50 });
    expect(apiMonitor.latency24h).toHaveLength(24);
    expect(apiMonitor.latency24h.at(-1)).toBe(50);
    expect(broken.uptime24h).toBeNull();
  });

  test('works with no monitors at all', async () => {
    await Monitor.deleteMany({});
    const { body } = await api.get('/api/dashboard').set(admin.auth);
    expect(body).toMatchObject({ summary: { total: 0, avgLatencyMs: null }, monitors: [] });
  });
});
