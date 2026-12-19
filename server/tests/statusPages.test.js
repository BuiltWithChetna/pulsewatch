import { beforeEach, describe, test } from 'node:test';
import { expect } from 'expect';
import { DailyStat } from '../src/models/DailyStat.js';
import { Maintenance } from '../src/models/Maintenance.js';
import { Monitor } from '../src/models/Monitor.js';
import { StatusUpdate } from '../src/models/StatusUpdate.js';
import { DAY_MS, lastDays } from '../src/utils/time.js';
import { api, createAdmin, createMember, useTestDb } from './helpers.js';

useTestDb();

let admin;
let website;
let database;
beforeEach(async () => {
  admin = await createAdmin();
  website = await Monitor.create({
    name: 'Website',
    url: 'https://internal.example/health',
    state: 'up',
    headers: [{ name: 'X-Api-Key', value: 'top-secret' }],
    lastError: 'private-error',
  });
  database = await Monitor.create({ name: 'Database', url: 'http://10.0.0.5', state: 'up' });
});

const createPage = async (fields = {}) => {
  const res = await api
    .post('/api/status-pages')
    .set(admin.auth)
    .send({
      slug: 'acme',
      title: 'Acme status',
      monitors: [website.id, database.id],
      published: true,
      ...fields,
    });
  return res.body.page;
};
const visit = (slug = 'acme') => api.get(`/api/public/status/${slug}`);

describe('managing status pages', () => {
  test('validates the address of the page and keeps it unique', async () => {
    const bad = await api
      .post('/api/status-pages')
      .set(admin.auth)
      .send({ slug: 'Not OK!', title: '', monitors: [] });
    expect(bad.body.details.map((detail) => detail.path)).toEqual(['slug', 'title']);

    await createPage();
    const duplicate = await api
      .post('/api/status-pages')
      .set(admin.auth)
      .send({ slug: 'acme', title: 'Copy', monitors: [] });
    expect([duplicate.status, duplicate.body.details[0].path]).toEqual([409, 'slug']);
  });

  test('members can look but not change', async () => {
    const page = await createPage();
    const member = await createMember(admin.auth);
    expect((await api.get(`/api/status-pages/${page.id}`).set(member.auth)).status).toBe(200);
    const res = await api
      .patch(`/api/status-pages/${page.id}`)
      .set(member.auth)
      .send({ title: 'Hacked' });
    expect(res.status).toBe(403);
  });

  test('deleting a page deletes its updates', async () => {
    const page = await createPage();
    await StatusUpdate.create({ page: page.id, title: 'T', message: 'M', phase: 'resolved' });
    await api.delete(`/api/status-pages/${page.id}`).set(admin.auth);
    expect(await StatusUpdate.countDocuments()).toBe(0);
    expect((await visit()).status).toBe(404);
  });
});

describe('the public page', () => {
  test('needs no account and shows monitors in the chosen order', async () => {
    await createPage();
    const res = await visit();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ title: 'Acme status', overall: 'operational' });
    expect(res.body.monitors.map((monitor) => monitor.name)).toEqual(['Website', 'Database']);
  });

  test('an unpublished page looks like one that does not exist', async () => {
    await createPage({ published: false });
    const [hidden, missing] = [await visit(), await visit('nope')];
    expect([hidden.status, missing.status]).toEqual([404, 404]);
    expect(hidden.body).toEqual(missing.body);
  });

  test('reveals nothing internal', async () => {
    await createPage();
    const res = await visit();
    expect(Object.keys(res.body.monitors[0]).sort()).toEqual(['days', 'name', 'status', 'uptime']);
    for (const secret of ['internal.example', '10.0.0.5', 'top-secret', 'private-error']) {
      expect(res.text).not.toContain(secret);
    }
    expect(res.text).not.toContain(website.id);
  });

  test('has one bar per day for 90 days, with "no data" where nothing was checked', async () => {
    await createPage();
    const today = lastDays(1)[0];
    await DailyStat.create({ monitor: website.id, day: today, checks: 4, okChecks: 3 });
    const [first, second] = (await visit()).body.monitors;
    expect(first.days).toHaveLength(90);
    expect(first.days.at(-1)).toEqual({ day: today, uptime: 75 });
    expect(first.days[0].uptime).toBeNull();
    expect(second.uptime).toBeNull();
  });

  test('the headline follows the monitors', async () => {
    await createPage();
    const overall = async () => (await visit()).body.overall;

    await Monitor.updateOne({ _id: website.id }, { state: 'down' });
    expect(await overall()).toBe('partial_outage');
    await Monitor.updateOne({ _id: database.id }, { state: 'down' });
    expect(await overall()).toBe('major_outage');
    await Monitor.updateMany({}, { paused: true });
    expect(await overall()).toBe('unknown');
  });

  test('announces maintenance without naming monitors from elsewhere', async () => {
    await createPage({ monitors: [website.id] });
    const now = Date.now();
    await Maintenance.create([
      {
        monitors: [website.id, database.id],
        startsAt: new Date(now - DAY_MS),
        endsAt: new Date(now + DAY_MS),
        note: 'Upgrading',
      },
      {
        monitors: [database.id],
        startsAt: new Date(now),
        endsAt: new Date(now + DAY_MS),
        note: 'Unrelated work',
      },
    ]);
    const { body } = await visit();
    expect(body.overall).toBe('maintenance');
    expect(body.maintenance).toHaveLength(1);
    expect(body.maintenance[0]).toMatchObject({ note: 'Upgrading', monitors: ['Website'] });
  });

  test('moves an update from active to past once it is resolved', async () => {
    const page = await createPage();
    const path = `/api/status-pages/${page.id}/updates`;
    const created = await api
      .post(path)
      .set(admin.auth)
      .send({ title: 'Slow pages', message: 'Looking into it.', phase: 'investigating' });
    expect(created.status).toBe(201);
    expect((await visit()).body.activeUpdates[0].title).toBe('Slow pages');

    await api
      .patch(`${path}/${created.body.update.id}`)
      .set(admin.auth)
      .send({ phase: 'resolved' });
    const { body } = await visit();
    expect(body.activeUpdates).toEqual([]);
    expect(body.pastUpdates[0]).toMatchObject({ title: 'Slow pages', phase: 'resolved' });
  });

  test('a deleted monitor disappears from the page', async () => {
    await createPage();
    await api.delete(`/api/monitors/${website.id}`).set(admin.auth);
    expect((await visit()).body.monitors.map((monitor) => monitor.name)).toEqual(['Database']);
  });
});
