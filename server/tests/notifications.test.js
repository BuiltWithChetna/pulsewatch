import { afterEach, beforeEach, describe, test } from 'node:test';
import { expect } from 'expect';
import { env } from '../src/config/env.js';
import { Channel } from '../src/models/Channel.js';
import { Maintenance } from '../src/models/Maintenance.js';
import { Monitor } from '../src/models/Monitor.js';
import { runMonitor } from '../src/services/monitorRunner.js';
import { buildPayload, flushNotifications } from '../src/services/notifier.js';
import { api, createAdmin, createMember, startServer, useTestDb } from './helpers.js';

useTestDb();

let admin;
let target;
let healthy;
let inbox;
let hookStatus;

// One server plays both roles: the monitored site and the webhook receiver.
beforeEach(async () => {
  admin = await createAdmin();
  healthy = false;
  hookStatus = 200;
  inbox = [];
  target = await startServer((req, res) => {
    if (req.url === '/site') {
      res.writeHead(healthy ? 200 : 500).end();
      return;
    }
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      inbox.push(JSON.parse(body));
      res.writeHead(hookStatus).end();
    });
  });
});

afterEach(async () => {
  env.blockPrivateTargets = false;
  await target.close();
});

const createChannel = (kind = 'webhook') =>
  Channel.create({ name: 'Ops', kind, url: `${target.url}/hook` });

async function createMonitor(channels) {
  const monitor = await Monitor.create({
    name: 'Shop',
    url: `${target.url}/site`,
    state: 'up',
    channels,
  });
  return async (times = 1) => {
    for (let run = 0; run < times; run += 1) await runMonitor(monitor);
    await flushNotifications();
  };
}

describe('outage notifications', () => {
  test('one message when it goes down and one when it recovers', async () => {
    const check = await createMonitor([await createChannel()]);
    await check(4);
    expect(inbox.map((message) => message.event)).toEqual(['down']);
    expect(inbox[0]).toMatchObject({
      monitor: { name: 'Shop' },
      outage: { error: 'Got status 500, expected 200-299', resolvedAt: null },
    });

    healthy = true;
    await check(3);
    expect(inbox.map((message) => message.event)).toEqual(['down', 'recovered']);
    expect(inbox[1].outage.resolvedAt).toEqual(expect.any(String));
  });

  test('no messages during maintenance', async () => {
    const check = await createMonitor([await createChannel()]);
    await Maintenance.create({
      monitors: [await Monitor.findOne()],
      startsAt: new Date(Date.now() - 1000),
      endsAt: new Date(Date.now() + 60_000),
    });
    await check(3);
    expect(inbox).toEqual([]);
  });

  test('a failing webhook is logged and does not break the check', async (t) => {
    const log = t.mock.method(console, 'error', () => {});
    hookStatus = 500;
    const check = await createMonitor([await createChannel()]);
    await check(2);
    expect((await Monitor.findOne()).state).toBe('down');
    expect(log.mock.calls[0].arguments[0]).toContain('status 500');
  });
});

describe('message formats', () => {
  const event = {
    type: 'down',
    monitor: { id: '1', name: 'Shop <!channel>', url: 'https://shop.example' },
    outage: { id: '2', firstError: 'Timed out', startedAt: new Date('2026-01-01T00:00:00Z') },
  };

  test('Slack gets escaped text, so names cannot ping a channel', () => {
    const payload = buildPayload('slack', event);
    expect(Object.keys(payload)).toEqual(['text']);
    expect(payload.text).toContain('DOWN: Shop &lt;!channel&gt;');
    expect(payload.text).toContain('Timed out');
  });

  test('Discord gets an embed with mentions switched off', () => {
    const payload = buildPayload('discord', event);
    expect(payload.embeds[0].title).toContain('DOWN: Shop');
    expect(payload.allowed_mentions).toEqual({ parse: [] });
  });

  test('a recovery says how long it was down', () => {
    const outage = { ...event.outage, resolvedAt: new Date('2026-01-01T01:05:00Z') };
    const payload = buildPayload('webhook', { ...event, type: 'recovered', outage });
    expect(payload.text).toBe('It was down for 1 h 5 min.');
  });
});

describe('channel API', () => {
  const hook = () => ({ name: 'Ops', kind: 'webhook', url: `${target.url}/secret-token` });

  test('the address is never returned, and is kept when not sent again', async () => {
    const created = await api.post('/api/channels').set(admin.auth).send(hook());
    expect(created.status).toBe(201);
    expect(JSON.stringify(created.body)).not.toContain('secret-token');

    const { id } = created.body.channel;
    const renamed = await api
      .patch(`/api/channels/${id}`)
      .set(admin.auth)
      .send({ name: 'On-call' });
    expect(renamed.body.channel.name).toBe('On-call');
    expect((await Channel.findById(id)).url).toContain('secret-token');
  });

  test('members can list channels but not change them', async () => {
    const member = await createMember(admin.auth);
    expect((await api.get('/api/channels').set(member.auth)).status).toBe(200);
    expect((await api.post('/api/channels').set(member.auth).send(hook())).status).toBe(403);
  });

  test('the test button delivers, or explains why not', async () => {
    const channel = await createChannel();
    const send = () => api.post(`/api/channels/${channel.id}/test`).set(admin.auth);
    expect((await send()).status).toBe(200);
    expect(inbox[0].event).toBe('test');

    hookStatus = 404;
    const refused = await send();
    expect(refused.status).toBe(502);
    expect(refused.body.error).toContain('status 404');

    env.blockPrivateTargets = true;
    expect((await send()).body.error).toContain('Private network addresses');
  });

  test('monitors only accept existing channels, and forget deleted ones', async () => {
    const channel = await createChannel();
    const monitor = { name: 'Shop', url: 'https://shop.example', channels: [channel.id] };
    const created = await api.post('/api/monitors').set(admin.auth).send(monitor);
    expect(created.status).toBe(201);

    await api.delete(`/api/channels/${channel.id}`).set(admin.auth);
    expect((await Monitor.findOne()).channels).toHaveLength(0);

    const res = await api.post('/api/monitors').set(admin.auth).send(monitor);
    expect([res.status, res.body.details[0].path]).toEqual([400, 'channels']);
  });
});

describe('maintenance API', () => {
  const inMinutes = (minutes) => new Date(Date.now() + minutes * 60_000).toISOString();

  test('a window in progress changes the displayed status until it is deleted', async () => {
    const monitor = await Monitor.create({ name: 'Shop', url: 'https://shop.example' });
    const status = async () =>
      (await api.get(`/api/monitors/${monitor.id}`).set(admin.auth)).body.monitor.status;

    const created = await api
      .post('/api/maintenance')
      .set(admin.auth)
      .send({ monitors: [monitor.id], startsAt: inMinutes(-5), endsAt: inMinutes(5) });
    expect(created.status).toBe(201);
    expect(created.body.maintenance.monitors[0].name).toBe('Shop');
    expect(await status()).toBe('maintenance');

    await api.delete(`/api/maintenance/${created.body.maintenance.id}`).set(admin.auth);
    expect(await status()).toBe('pending');
  });

  test('rejects impossible windows', async () => {
    const monitor = await Monitor.create({ name: 'Shop', url: 'https://shop.example' });
    const cases = [
      [{ monitors: [], startsAt: inMinutes(0), endsAt: inMinutes(5) }, 'monitors'],
      [{ monitors: [monitor.id], startsAt: inMinutes(5), endsAt: inMinutes(1) }, 'endsAt'],
      [{ monitors: [monitor.id], startsAt: inMinutes(-9), endsAt: inMinutes(-5) }, 'endsAt'],
      [{ monitors: [monitor.id], startsAt: 'soon', endsAt: inMinutes(5) }, 'startsAt'],
      [{ monitors: [admin.user.id], startsAt: inMinutes(0), endsAt: inMinutes(5) }, 'monitors'],
    ];
    for (const [body, path] of cases) {
      const res = await api.post('/api/maintenance').set(admin.auth).send(body);
      expect([res.status, res.body.details?.[0].path]).toEqual([400, path]);
    }
  });
});
