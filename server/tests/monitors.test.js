import { beforeEach, describe, test } from 'node:test';
import { expect } from 'expect';
import { CheckResult } from '../src/models/CheckResult.js';
import { Monitor } from '../src/models/Monitor.js';
import { Outage } from '../src/models/Outage.js';
import { api, createAdmin, createMember, useTestDb } from './helpers.js';

useTestDb();

const UNKNOWN_ID = '507f1f77bcf86cd799439011';
const valid = { name: 'Website', url: 'https://example.com/' };

let admin;
beforeEach(async () => {
  admin = await createAdmin();
});

const create = (body = valid) => api.post('/api/monitors').set(admin.auth).send(body);

describe('monitor CRUD', () => {
  test('creates a monitor with sensible defaults', async () => {
    const res = await create();
    expect(res.status).toBe(201);
    expect(res.body.monitor).toMatchObject({
      name: 'Website',
      method: 'GET',
      expectedStatus: { min: 200, max: 299 },
      intervalSec: 60,
      failThreshold: 2,
      status: 'pending',
    });
  });

  test('rejects bad values and names each field', async () => {
    const res = await create({
      name: ' ',
      url: 'ftp://example.com',
      intervalSec: 5,
      timeoutMs: 999_999,
      expectedStatus: { min: 99, max: 700 },
    });
    expect(res.status).toBe(400);
    expect(res.body.details.map((detail) => detail.path).sort()).toEqual([
      'expectedStatus.max',
      'expectedStatus.min',
      'intervalSec',
      'name',
      'timeoutMs',
      'url',
    ]);
  });

  test('rejects combinations that cannot work', async () => {
    const cases = [
      [{ expectedStatus: { min: 300, max: 200 } }, 'expectedStatus.max'],
      [{ intervalSec: 30, timeoutMs: 30_000 }, 'timeoutMs'],
      [{ method: 'HEAD', keyword: 'hello' }, 'keyword'],
      [{ url: 'https://user:pass@example.com' }, 'url'],
      [{ headers: [{ name: 'Host', value: 'x' }] }, 'headers.0.name'],
    ];
    for (const [fields, path] of cases) {
      const res = await create({ ...valid, ...fields });
      expect([res.status, res.body.details?.[0].path]).toEqual([400, path]);
    }
  });

  test('a PATCH changes only what it mentions', async () => {
    const { monitor } = (await create({ ...valid, intervalSec: 300, tags: ['prod'] })).body;
    const res = await api
      .patch(`/api/monitors/${monitor.id}`)
      .set(admin.auth)
      .send({ name: 'Renamed' });
    expect(res.status).toBe(200);
    expect(res.body.monitor).toMatchObject({ name: 'Renamed', intervalSec: 300, tags: ['prod'] });
  });

  test('a client cannot set engine-owned fields', async () => {
    const res = await create({ ...valid, state: 'up', consecutiveOks: 99, paused: true });
    expect(res.body.monitor).toMatchObject({ state: 'pending', consecutiveOks: 0, paused: false });
  });

  test('unknown ids are 404 and malformed ids are 400', async () => {
    const unknown = await api.get(`/api/monitors/${UNKNOWN_ID}`).set(admin.auth);
    const malformed = await api.get('/api/monitors/123').set(admin.auth);
    expect([unknown.status, malformed.status]).toEqual([404, 400]);
  });

  test('needs a signed-in user', async () => {
    expect((await api.get('/api/monitors')).status).toBe(401);
  });

  test('members can create monitors but not delete them', async () => {
    const member = await createMember(admin.auth);
    const created = await api.post('/api/monitors').set(member.auth).send(valid);
    expect(created.status).toBe(201);
    const path = `/api/monitors/${created.body.monitor.id}`;
    expect((await api.delete(path).set(member.auth)).status).toBe(403);
    expect((await api.delete(path).set(admin.auth)).status).toBe(204);
  });

  test('deleting a monitor deletes its history', async () => {
    const { monitor } = (await create()).body;
    await CheckResult.create({ monitor: monitor.id, at: new Date(), ok: true });
    await Outage.create({ monitor: monitor.id, startedAt: new Date(), open: true });
    await api.delete(`/api/monitors/${monitor.id}`).set(admin.auth);
    expect(await CheckResult.countDocuments()).toBe(0);
    expect(await Outage.countDocuments()).toBe(0);
  });
});

describe('secret headers', () => {
  const withKey = { ...valid, headers: [{ name: 'X-Api-Key', value: 'top-secret' }] };
  const savedHeader = async (id) => (await Monitor.findById(id)).headers[0].value;

  test('values are masked, and survive being saved again', async () => {
    const { monitor } = (await create(withKey)).body;
    expect(JSON.stringify(monitor)).not.toContain('top-secret');

    const res = await api
      .patch(`/api/monitors/${monitor.id}`)
      .set(admin.auth)
      .send({ name: 'Renamed', headers: monitor.headers });
    expect(res.status).toBe(200);
    expect(await savedHeader(monitor.id)).toBe('top-secret');
  });

  test('cannot be carried over to another site', async () => {
    const { monitor } = (await create(withKey)).body;
    const path = `/api/monitors/${monitor.id}`;

    const moved = { url: 'https://attacker.example/' };
    const attempts = await Promise.all([
      api.patch(path).set(admin.auth).send(moved),
      api.patch(path).set(admin.auth).send({ ...moved, headers: monitor.headers }),
    ]);
    expect(attempts.map((res) => res.status)).toEqual([400, 400]);
    expect(attempts[0].body.details[0].path).toBe('headers.0.value');

    const samePlace = await api
      .patch(path)
      .set(admin.auth)
      .send({ url: 'https://example.com/other' });
    expect(samePlace.status).toBe(200);
  });
});

describe('simultaneous edits', () => {
  test('cannot be combined to send a saved header to another site', async () => {
    const { monitor } = (
      await create({ ...valid, headers: [{ name: 'X-Api-Key', value: 'top-secret' }] })
    ).body;
    const edit = (body) => api.patch(`/api/monitors/${monitor.id}`).set(admin.auth).send(body);

    // Each edit is allowed by itself. Together they would pair the new address
    // with the old secret, unless the second one notices the first.
    const responses = await Promise.all([
      edit({ url: 'https://attacker.example/', headers: [] }),
      edit({ headers: [...monitor.headers, { name: 'X-Other', value: '1' }] }),
    ]);

    const saved = await Monitor.findById(monitor.id);
    const leaks = saved.url.includes('attacker') && saved.headers.length > 0;
    expect(leaks).toBe(false);
    expect(responses.map((res) => res.status).sort()).toEqual([200, 409]);
  });

  test('cannot be combined into settings that are invalid together', async () => {
    const { monitor } = (await create({ ...valid, intervalSec: 60, timeoutMs: 5000 })).body;
    const edit = (body) => api.patch(`/api/monitors/${monitor.id}`).set(admin.auth).send(body);
    const responses = await Promise.all([edit({ intervalSec: 30 }), edit({ timeoutMs: 30_000 })]);

    expect(responses.map((res) => res.status).sort()).toEqual([200, 409]);
    const { intervalSec, timeoutMs } = await Monitor.findById(monitor.id);
    expect(timeoutMs).toBeLessThan(intervalSec * 1000);
  });

  test('do not conflict with a check that finishes meanwhile', async () => {
    const { monitor } = (await create()).body;
    const loaded = await Monitor.findById(monitor.id);
    await Monitor.updateOne({ _id: monitor.id }, { $inc: { consecutiveFails: 1 } });
    loaded.name = 'Renamed';
    await loaded.save();
    const saved = await Monitor.findById(monitor.id);
    expect(saved).toMatchObject({ name: 'Renamed', consecutiveFails: 1 });
  });
});

describe('pause and resume', () => {
  test('pausing closes the open outage, and repeating it is a conflict', async () => {
    const { monitor } = (await create()).body;
    await Monitor.updateOne({ _id: monitor.id }, { state: 'down', consecutiveFails: 5 });
    await Outage.create({ monitor: monitor.id, startedAt: new Date(), open: true });
    const post = (action) => api.post(`/api/monitors/${monitor.id}/${action}`).set(admin.auth);

    const paused = await post('pause');
    expect(paused.body.monitor).toMatchObject({ status: 'paused', consecutiveFails: 0 });
    expect(await Outage.countDocuments({ open: true })).toBe(0);
    expect((await post('pause')).status).toBe(409);

    expect((await post('resume')).body.monitor.status).toBe('pending');
    expect((await post('resume')).status).toBe(409);
  });
});

describe('check history', () => {
  test('pages through checks without gaps or repeats, even at equal times', async () => {
    const { monitor } = (await create()).body;
    const at = new Date();
    await CheckResult.insertMany(
      Array.from({ length: 5 }, (_, index) => ({ monitor: monitor.id, at, ok: true, latencyMs: index })),
    );

    const seen = [];
    let cursor = '';
    do {
      const res = await api
        .get(`/api/monitors/${monitor.id}/checks`)
        .query({ limit: 2, ...(cursor && { before: cursor }) })
        .set(admin.auth);
      seen.push(...res.body.checks.map((check) => check.latencyMs));
      cursor = res.body.nextCursor;
    } while (cursor);
    expect(seen).toEqual([4, 3, 2, 1, 0]);
  });

  test('rejects a made-up cursor', async () => {
    const { monitor } = (await create()).body;
    const res = await api.get(`/api/monitors/${monitor.id}/checks?before=abc`).set(admin.auth);
    expect(res.status).toBe(400);
  });
});
