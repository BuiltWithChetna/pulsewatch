import { beforeEach, describe, test } from 'node:test';
import { expect } from 'expect';
import { CheckResult } from '../src/models/CheckResult.js';
import { DailyStat } from '../src/models/DailyStat.js';
import { Maintenance } from '../src/models/Maintenance.js';
import { Monitor } from '../src/models/Monitor.js';
import { Outage } from '../src/models/Outage.js';
import { recordCheck } from '../src/services/stateMachine.js';
import { useTestDb } from './helpers.js';

useTestDb();

const START = new Date('2026-01-10T12:00:00Z').getTime();
const atMinute = (minute) => new Date(START + minute * 60_000);

const pass = (minute = 0) => ({
  at: atMinute(minute),
  ok: true,
  statusCode: 200,
  latencyMs: 100,
  error: null,
});
const fail = (minute = 0) => ({
  at: atMinute(minute),
  ok: false,
  statusCode: 500,
  latencyMs: 50,
  error: 'Got status 500, expected 200-299',
});

let id;
const createMonitor = async (fields = {}) => {
  const monitor = await Monitor.create({
    name: 'API',
    url: 'http://example.com',
    state: 'up',
    ...fields,
  });
  id = monitor.id;
};
const currentState = async () => (await Monitor.findById(id)).state;

beforeEach(() => createMonitor());

describe('going down', () => {
  test('one failure is not an outage when the threshold is 2', async () => {
    expect(await recordCheck(id, fail())).toBeNull();
    expect(await currentState()).toBe('up');
    expect(await Outage.countDocuments()).toBe(0);
  });

  test('a success in between resets the count', async () => {
    await recordCheck(id, fail(0));
    await recordCheck(id, pass(1));
    await recordCheck(id, fail(2));
    expect(await currentState()).toBe('up');
  });

  test('the second failure in a row opens an outage that began with the first', async () => {
    await recordCheck(id, fail(0));
    const change = await recordCheck(id, fail(1));
    expect(change.type).toBe('down');
    expect(await currentState()).toBe('down');

    const outage = await Outage.findOne();
    expect(outage).toMatchObject({ open: true, failedChecks: 2, startedAt: atMinute(0) });
    expect(outage.firstError).toContain('500');
  });

  test('further failures are counted but reported only once', async () => {
    await recordCheck(id, fail(0));
    await recordCheck(id, fail(1));
    expect(await recordCheck(id, fail(2))).toBeNull();
    expect(await Outage.countDocuments()).toBe(1);
    expect((await Outage.findOne()).failedChecks).toBe(3);
  });

  test('parallel failures open exactly one outage and report it once', async () => {
    await recordCheck(id, fail(0));
    const changes = await Promise.all(Array.from({ length: 10 }, () => recordCheck(id, fail(1))));
    expect(changes.filter(Boolean)).toHaveLength(1);
    expect(await Outage.countDocuments()).toBe(1);
    expect(await currentState()).toBe('down');
  });
});

describe('recovering', () => {
  test('closes the outage and reports it once', async () => {
    await recordCheck(id, fail(0));
    await recordCheck(id, fail(1));
    const changes = await Promise.all([recordCheck(id, pass(5)), recordCheck(id, pass(5))]);
    expect(changes.filter(Boolean).map((change) => change.type)).toEqual(['recovered']);
    expect(await currentState()).toBe('up');

    const outage = await Outage.findOne();
    expect(outage.open).toBeUndefined();
    expect(outage.resolvedAt).toEqual(atMinute(5));
  });

  test('waits for recoverThreshold successes', async () => {
    await createMonitor({ recoverThreshold: 2 });
    await recordCheck(id, fail(0));
    await recordCheck(id, fail(1));
    expect(await recordCheck(id, pass(2))).toBeNull();
    expect(await currentState()).toBe('down');
    expect((await recordCheck(id, pass(3))).type).toBe('recovered');
  });

  test('a monitor can have many outages, one after another', async () => {
    for (const minute of [0, 10, 20]) {
      await recordCheck(id, fail(minute));
      await recordCheck(id, fail(minute + 1));
      await recordCheck(id, pass(minute + 2));
    }
    expect(await Outage.countDocuments()).toBe(3);
  });

  test('a new monitor becomes up without announcing a recovery', async () => {
    await createMonitor({ state: 'pending' });
    expect(await recordCheck(id, pass())).toBeNull();
    expect(await currentState()).toBe('up');
  });
});

describe('after a crash between opening the outage and updating the monitor', () => {
  beforeEach(async () => {
    await Monitor.updateOne({ _id: id }, { consecutiveFails: 2, failingSince: atMinute(0) });
    await Outage.create({ monitor: id, startedAt: atMinute(0), open: true });
  });

  test('the next failure repairs the state', async () => {
    expect(await recordCheck(id, fail(1))).toBeNull();
    expect(await currentState()).toBe('down');
    expect(await Outage.countDocuments()).toBe(1);
  });

  test('the next success closes the outage', async () => {
    expect((await recordCheck(id, pass(1))).type).toBe('recovered');
    expect(await Outage.countDocuments({ open: true })).toBe(0);
  });
});

describe('maintenance', () => {
  beforeEach(() =>
    Maintenance.create({ monitors: [id], startsAt: atMinute(0), endsAt: atMinute(10) }),
  );

  test('failures are stored, but open no outage and do not affect uptime', async () => {
    for (const minute of [1, 2, 3]) await recordCheck(id, fail(minute));
    expect(await currentState()).toBe('up');
    expect(await Outage.countDocuments()).toBe(0);
    expect(await CheckResult.countDocuments({ maintenance: true })).toBe(3);
    expect(await DailyStat.countDocuments()).toBe(0);
  });

  test('failures during the window do not count towards the threshold afterwards', async () => {
    await recordCheck(id, fail(9));
    await recordCheck(id, fail(10));
    expect(await Outage.countDocuments()).toBe(0);
    await recordCheck(id, fail(11));
    expect(await Outage.countDocuments()).toBe(1);
  });
});

describe('history', () => {
  test('the daily rollup counts checks and sums the latency of successes', async () => {
    await recordCheck(id, pass(0));
    await recordCheck(id, pass(1));
    await recordCheck(id, fail(2));
    const stat = await DailyStat.findOne({ monitor: id, day: '2026-01-10' });
    expect(stat).toMatchObject({ checks: 3, okChecks: 2, latencySum: 200 });
  });

  test('the first checks of a day can arrive together', async () => {
    await Promise.all(Array.from({ length: 10 }, () => recordCheck(id, pass())));
    expect(await DailyStat.countDocuments()).toBe(1);
    expect((await DailyStat.findOne()).checks).toBe(10);
  });

  test('results of paused or deleted monitors are dropped', async () => {
    await Monitor.updateOne({ _id: id }, { paused: true });
    expect(await recordCheck(id, fail())).toBeNull();
    await Monitor.deleteOne({ _id: id });
    expect(await recordCheck(id, fail())).toBeNull();
    expect(await CheckResult.countDocuments()).toBe(0);
  });

  test('raw results expire by themselves', async () => {
    const indexes = await CheckResult.collection.indexes();
    const ttl = indexes.find((index) => index.expireAfterSeconds);
    expect(ttl).toMatchObject({ key: { at: 1 }, expireAfterSeconds: 30 * 24 * 3600 });
  });
});
