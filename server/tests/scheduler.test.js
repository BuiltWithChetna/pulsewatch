import { describe, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { expect } from 'expect';
import { claimDueMonitor, createScheduler } from '../src/jobs/scheduler.js';
import { CheckResult } from '../src/models/CheckResult.js';
import { Monitor } from '../src/models/Monitor.js';
import { Outage } from '../src/models/Outage.js';
import { api, createAdmin, startServer, useTestDb } from './helpers.js';

useTestDb();

const createMonitors = (count, fields = {}) =>
  Monitor.create(
    Array.from({ length: count }, (_, index) => ({
      name: `Monitor ${index}`,
      url: 'http://example.com',
      ...fields,
    })),
  );

/** Waits until the condition holds, or fails the test after two seconds. */
async function until(condition) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await condition()) return;
    await sleep(20);
  }
  throw new Error('The expected condition was never met');
}

describe('claiming due monitors', () => {
  test('schedules the next check one interval ahead', async () => {
    await createMonitors(1, { intervalSec: 300 });
    const now = new Date();
    const claimed = await claimDueMonitor(now);
    expect(claimed.nextCheckAt.getTime()).toBe(now.getTime() + 300_000);
    expect(await claimDueMonitor(now)).toBeNull();
  });

  test('competing workers never claim the same monitor', async () => {
    await createMonitors(5);
    const claims = await Promise.all(Array.from({ length: 20 }, () => claimDueMonitor()));
    const ids = claims.filter(Boolean).map((monitor) => monitor.id);
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
  });

  test('skips paused monitors and those not yet due', async () => {
    await createMonitors(1, { paused: true });
    await createMonitors(1, { nextCheckAt: new Date(Date.now() + 60_000) });
    expect(await claimDueMonitor()).toBeNull();
  });
});

describe('running checks', () => {
  test('respects the concurrency limit and still gets through everything', async () => {
    await createMonitors(7);
    let running = 0;
    let peak = 0;
    let finished = 0;
    const scheduler = createScheduler({
      maxConcurrent: 3,
      run: async () => {
        running += 1;
        peak = Math.max(peak, running);
        await sleep(20);
        running -= 1;
        finished += 1;
      },
    });
    await scheduler.tick();
    await until(() => finished === 7);
    await scheduler.stop();
    expect(peak).toBe(3);
  });

  test('a crashing check does not stop the others', async (t) => {
    t.mock.method(console, 'error', () => {});
    await createMonitors(3);
    let attempts = 0;
    const scheduler = createScheduler({
      maxConcurrent: 1,
      run: async () => {
        attempts += 1;
        throw new Error('boom');
      },
    });
    await scheduler.tick();
    await until(() => attempts === 3);
    await scheduler.stop();
  });

  test('stop() waits for running checks', async () => {
    await createMonitors(1);
    let finished = false;
    const scheduler = createScheduler({
      run: async () => {
        await sleep(50);
        finished = true;
      },
    });
    await scheduler.tick();
    await scheduler.stop();
    expect(finished).toBe(true);
  });
});

describe('the whole engine against a real server', () => {
  test('detects an outage and the recovery', async () => {
    let healthy = false;
    const target = await startServer((_req, res) => {
      res.writeHead(healthy ? 200 : 503).end();
    });
    const { auth } = await createAdmin();
    const created = await api
      .post('/api/monitors')
      .set(auth)
      .send({ name: 'Local', url: target.url });
    const path = `/api/monitors/${created.body.monitor.id}`;

    const scheduler = createScheduler();
    await scheduler.tick();
    await until(() => CheckResult.exists({ ok: false }));
    await scheduler.stop();

    const second = await api.post(`${path}/check-now`).set(auth);
    expect(second.body.result).toMatchObject({ ok: false, statusCode: 503 });
    expect(second.body.monitor.status).toBe('down');

    healthy = true;
    const third = await api.post(`${path}/check-now`).set(auth);
    expect(third.body.monitor.status).toBe('up');

    const { outages } = (await api.get(`${path}/outages`).set(auth)).body;
    expect(outages).toHaveLength(1);
    expect(outages[0].resolvedAt).toEqual(expect.any(String));
    expect(await Outage.countDocuments({ open: true })).toBe(0);
    await target.close();
  });

  test('a paused monitor cannot be checked', async () => {
    const { auth } = await createAdmin();
    const [monitor] = await createMonitors(1, { paused: true });
    const res = await api.post(`/api/monitors/${monitor.id}/check-now`).set(auth);
    expect(res.status).toBe(409);
  });
});
