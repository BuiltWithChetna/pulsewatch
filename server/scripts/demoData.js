import { Channel } from '../src/models/Channel.js';
import { CheckResult } from '../src/models/CheckResult.js';
import { DailyStat } from '../src/models/DailyStat.js';
import { Maintenance } from '../src/models/Maintenance.js';
import { Monitor } from '../src/models/Monitor.js';
import { Outage } from '../src/models/Outage.js';
import { StatusPage } from '../src/models/StatusPage.js';
import { StatusUpdate } from '../src/models/StatusUpdate.js';
import { createUser } from '../src/services/users.js';
import { DAY_MS, HOUR_MS, dayKey } from '../src/utils/time.js';
import { DEMO_TARGET_PORT } from './demoTarget.js';

export const DEMO_PASSWORD = 'demo-password';
export const DEMO_ADMIN = 'admin@example.com';
export const DEMO_MEMBER = 'member@example.com';

const TARGET = `http://127.0.0.1:${DEMO_TARGET_PORT}`;
const CHECK_EVERY_MS = 5 * 60_000;
const DETAILED_DAYS = 7;
const HISTORY_DAYS = 90;
const CHECKS_PER_DAY = DAY_MS / CHECK_EVERY_MS;

/** `failures` are made-up outages: [hours ago it began, hours it lasted]. */
const DEMO_MONITORS = [
  { name: 'Online shop', path: '/shop', keyword: 'Welcome', latency: 45, failures: [], badDays: [41] },
  {
    name: 'Payments API',
    path: '/payments',
    latency: 120,
    failures: [
      [5, 0.5],
      [52, 1.5],
    ],
    badDays: [12, 33, 60],
  },
  { name: 'Search', path: '/search', latency: 340, failures: [[99, 0.75]], badDays: [25] },
  { name: 'Reports', path: '/reports', latency: 210, failures: [[2, Infinity]], badDays: [18, 19, 47] },
];

/** Random-looking numbers from 0 to 1 that are the same on every run. */
function createRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 16_807) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

/** Checks of the last days, slower during the day than at night. */
function makeChecks(monitor, { latency, failures }, now, random) {
  const checks = [];
  for (let at = now - DETAILED_DAYS * DAY_MS; at < now; at += CHECK_EVERY_MS) {
    const hoursAgo = (now - at) / HOUR_MS;
    const failing = failures.some(([start, length]) => hoursAgo <= start && hoursAgo > start - length);
    const timeOfDay = 1 + 0.25 * Math.sin((at / DAY_MS) * 2 * Math.PI);
    checks.push({
      monitor: monitor.id,
      at: new Date(at),
      ok: !failing,
      statusCode: failing ? 503 : 200,
      latencyMs: Math.round(latency * timeOfDay * (0.85 + random() * 0.3)),
      error: failing ? 'Got status 503, expected 200-299' : null,
    });
  }
  return checks;
}

function makeDailyStats(monitor, { latency, badDays }, checks, now) {
  const byDay = Map.groupBy(checks, (check) => dayKey(check.at));
  const stats = [...byDay].map(([day, dayChecks]) => {
    const successes = dayChecks.filter((check) => check.ok);
    return {
      monitor: monitor.id,
      day,
      checks: dayChecks.length,
      okChecks: successes.length,
      latencySum: successes.reduce((sum, check) => sum + check.latencyMs, 0),
    };
  });

  for (let daysAgo = DETAILED_DAYS + 1; daysAgo < HISTORY_DAYS; daysAgo += 1) {
    const failed = badDays.includes(daysAgo) ? 5 + (daysAgo % 4) * 8 : 0;
    const okChecks = CHECKS_PER_DAY - failed;
    stats.push({
      monitor: monitor.id,
      day: dayKey(new Date(now - daysAgo * DAY_MS)),
      checks: CHECKS_PER_DAY,
      okChecks,
      latencySum: okChecks * latency,
    });
  }
  return stats;
}

function makeOutages(monitor, { failures }, now) {
  return failures.map(([start, length]) => {
    const startedAt = now - start * HOUR_MS;
    const ongoing = length === Infinity;
    const lasted = ongoing ? start : length;
    return {
      monitor: monitor.id,
      startedAt: new Date(startedAt),
      firstError: 'Got status 503, expected 200-299',
      failedChecks: Math.round((lasted * HOUR_MS) / CHECK_EVERY_MS),
      ...(ongoing ? { open: true } : { resolvedAt: new Date(startedAt + length * HOUR_MS) }),
    };
  });
}

async function addMonitor(definition, channels, adminId, now, random) {
  const { name, path, keyword = '', failures } = definition;
  const isDown = failures.some(([, length]) => length === Infinity);
  const monitor = await Monitor.create({
    name,
    keyword,
    url: `${TARGET}${path}`,
    tags: ['demo'],
    channels,
    createdBy: adminId,
    state: isDown ? 'down' : 'up',
  });

  const checks = makeChecks(monitor, definition, now, random);
  const latest = checks.at(-1);
  await Monitor.updateOne(
    { _id: monitor.id },
    { lastCheckedAt: latest.at, lastLatencyMs: latest.latencyMs, lastError: latest.error },
  );
  await CheckResult.insertMany(checks);
  await DailyStat.insertMany(makeDailyStats(monitor, definition, checks, now));
  await Outage.insertMany(makeOutages(monitor, definition, now));
  return monitor;
}

/** Fills an empty database. All history is invented; new checks are real. */
export async function addDemoData() {
  const now = Date.now();
  const random = createRandom(42);

  const admin = await createUser({
    name: 'Demo Admin',
    email: DEMO_ADMIN,
    password: DEMO_PASSWORD,
    role: 'admin',
  });
  await createUser({ name: 'Demo Member', email: DEMO_MEMBER, password: DEMO_PASSWORD });

  const channel = await Channel.create({
    name: 'Demo alerts',
    kind: 'webhook',
    url: `${TARGET}/hook`,
  });

  const monitors = [];
  for (const definition of DEMO_MONITORS) {
    monitors.push(await addMonitor(definition, [channel.id], admin.id, now, random));
  }
  // One real website, to show the certificate check.
  await Monitor.create({
    name: 'Example website',
    url: 'https://example.com/',
    intervalSec: 300,
    tags: ['external'],
    createdBy: admin.id,
  });

  const page = await StatusPage.create({
    slug: 'demo',
    title: 'Demo shop status',
    description: 'Live status of our services',
    monitors: monitors.map((monitor) => monitor.id),
    published: true,
  });
  await StatusUpdate.create([
    {
      page: page.id,
      title: 'Reports are unavailable',
      message: 'We found the cause and are working on a fix. Your data is safe.',
      phase: 'identified',
    },
    {
      page: page.id,
      title: 'Slow payments',
      message: 'Payments were delayed for some customers. This has been fixed.',
      phase: 'resolved',
    },
  ]);
  await Maintenance.create({
    monitors: [monitors[2].id],
    startsAt: new Date(now + DAY_MS),
    endsAt: new Date(now + DAY_MS + 2 * HOUR_MS),
    note: 'Search will be moved to faster servers',
    createdBy: admin.id,
  });
}
