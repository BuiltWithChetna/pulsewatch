import { Channel } from '../models/Channel.js';
import { CheckResult } from '../models/CheckResult.js';
import { DailyStat } from '../models/DailyStat.js';
import { Maintenance } from '../models/Maintenance.js';
import { Monitor } from '../models/Monitor.js';
import { Outage } from '../models/Outage.js';
import { StatusPage } from '../models/StatusPage.js';
import { assertAllExist } from '../utils/assertAllExist.js';
import { HttpError, fieldError } from '../utils/HttpError.js';
import { BlockedTargetError, assertAllowedUrl } from '../utils/outbound.js';
import { isUnderMaintenance, monitorsUnderMaintenance } from './maintenance.js';

/** Shown instead of saved header values, which are often API keys. */
export const HEADER_MASK = '••••••••';

/** What the API returns for a monitor. `status` is what the interface displays. */
export function presentMonitor(monitor, inMaintenance) {
  let status = monitor.state;
  if (monitor.paused) status = 'paused';
  else if (inMaintenance) status = 'maintenance';

  return {
    ...monitor.toJSON(),
    headers: monitor.headers.map(({ name }) => ({ name, value: HEADER_MASK })),
    status,
  };
}

async function presentWithMaintenance(monitor) {
  return presentMonitor(monitor, await isUnderMaintenance(monitor.id));
}

export async function findMonitor(id) {
  const monitor = await Monitor.findById(id);
  if (!monitor) throw new HttpError(404, 'Monitor not found.');
  return monitor;
}

export async function listMonitors() {
  const [monitors, inMaintenance] = await Promise.all([
    Monitor.find().sort({ name: 1 }),
    monitorsUnderMaintenance(),
  ]);
  return monitors.map((monitor) => presentMonitor(monitor, inMaintenance.has(monitor.id)));
}

export async function getMonitor(id) {
  return presentWithMaintenance(await findMonitor(id));
}

/** Rules that involve more than one field, checked on the complete monitor. */
function assertConsistent(monitor) {
  const { expectedStatus, intervalSec, keyword, method, timeoutMs, url } = monitor;
  if (expectedStatus.min > expectedStatus.max) {
    throw fieldError('expectedStatus.max', 'The end of the range must not be below the start.');
  }
  // Also guarantees that two scheduled checks of one monitor never overlap.
  if (timeoutMs >= intervalSec * 1000) {
    throw fieldError('timeoutMs', 'The timeout must be shorter than the interval.');
  }
  if (method === 'HEAD' && keyword) {
    throw fieldError('keyword', 'HEAD responses have no body to search. Use GET instead.');
  }
  try {
    assertAllowedUrl(new URL(url));
  } catch (error) {
    if (error instanceof BlockedTargetError) throw fieldError('url', `${error.message}.`);
    throw error;
  }
}

/**
 * Replaces masked header values with the saved ones. They have to be typed again
 * when the URL moves to another site; otherwise anyone able to edit a monitor
 * could read a hidden API key by pointing the monitor at their own server.
 */
function restoreMaskedHeaders(headers, monitor, newUrl) {
  const saved = new Map(monitor.headers.map(({ name, value }) => [name.toLowerCase(), value]));
  const sameSite = monitor.url ? new URL(newUrl).origin === new URL(monitor.url).origin : false;

  return headers.map(({ name, value }, index) => {
    if (!value.includes('•')) return { name, value };
    const savedValue = saved.get(name.toLowerCase());
    if (value !== HEADER_MASK || savedValue === undefined || !sameSite) {
      throw fieldError(`headers.${index}.value`, 'Enter this value again.');
    }
    return { name, value: savedValue };
  });
}

export async function createMonitor(fields, userId) {
  const monitor = new Monitor({ createdBy: userId });
  const headers = restoreMaskedHeaders(fields.headers ?? [], monitor, fields.url);
  monitor.set({ ...fields, headers });
  assertConsistent(monitor);
  await assertAllExist(Channel, monitor.channels, 'channels');
  await monitor.save();
  return presentWithMaintenance(monitor);
}

export async function updateMonitor(id, fields) {
  const monitor = await findMonitor(id);
  const url = fields.url ?? monitor.url;
  const submittedHeaders =
    fields.headers ?? monitor.headers.map(({ name }) => ({ name, value: HEADER_MASK }));
  const headers = restoreMaskedHeaders(submittedHeaders, monitor, url);

  if (url !== monitor.url) {
    monitor.set({ sslCheckedAt: undefined, sslExpiresAt: undefined });
  }
  monitor.set({ ...fields, headers, nextCheckAt: new Date() });
  assertConsistent(monitor);
  await assertAllExist(Channel, monitor.channels, 'channels');
  // save() writes only the changed fields, so it cannot overwrite the counters
  // of a check that finishes at the same moment.
  await monitor.save();
  return presentWithMaintenance(monitor);
}

const RESET_STATE = {
  $set: { state: 'pending', consecutiveFails: 0, consecutiveOks: 0 },
  $unset: { failingSince: 1, lastError: 1 },
};

/** Stops checking and closes any open outage, as nobody can tell when it ends. */
export async function pauseMonitor(id) {
  await findMonitor(id);
  const monitor = await Monitor.findOneAndUpdate(
    { _id: id, paused: false },
    { ...RESET_STATE, $set: { ...RESET_STATE.$set, paused: true } },
    { returnDocument: 'after' },
  );
  if (!monitor) throw new HttpError(409, 'This monitor is already paused.');
  await Outage.updateOne(
    { monitor: id, open: true },
    { $set: { resolvedAt: new Date() }, $unset: { open: 1 } },
  );
  return presentWithMaintenance(monitor);
}

export async function resumeMonitor(id) {
  await findMonitor(id);
  const monitor = await Monitor.findOneAndUpdate(
    { _id: id, paused: true },
    { $set: { paused: false, nextCheckAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!monitor) throw new HttpError(409, 'This monitor is already running.');
  return presentWithMaintenance(monitor);
}

/** Deletes a monitor with its history. The monitor goes first, so checks stop. */
export async function deleteMonitor(id) {
  const { deletedCount } = await Monitor.deleteOne({ _id: id });
  if (deletedCount === 0) throw new HttpError(404, 'Monitor not found.');
  await Promise.all([
    CheckResult.deleteMany({ monitor: id }),
    DailyStat.deleteMany({ monitor: id }),
    Outage.deleteMany({ monitor: id }),
    Maintenance.updateMany({ monitors: id }, { $pull: { monitors: id } }),
    StatusPage.updateMany({ monitors: id }, { $pull: { monitors: id } }),
  ]);
}

/**
 * Newest checks first, one page at a time. The cursor is the time and id of the
 * last row, so new checks arriving meanwhile do not shift the pages.
 */
export async function listChecks(monitorId, { limit, before }) {
  await findMonitor(monitorId);
  const filter = { monitor: monitorId };
  if (before) {
    const [, time, id] = /^(\d{1,15})_([0-9a-f]{24})$/.exec(before) ?? [];
    if (!id) throw new HttpError(400, 'Invalid page cursor.');
    const at = new Date(Number(time));
    filter.$or = [{ at: { $lt: at } }, { at, _id: { $lt: id } }];
  }

  // One extra row tells us whether another page exists.
  const rows = await CheckResult.find(filter)
    .sort({ at: -1, _id: -1 })
    .limit(limit + 1);
  const checks = rows.slice(0, limit);
  const last = checks.at(-1);
  const nextCursor = rows.length > limit ? `${last.at.getTime()}_${last.id}` : null;
  return { checks, nextCursor };
}

export async function listOutages(monitorId) {
  await findMonitor(monitorId);
  return Outage.find({ monitor: monitorId }).sort({ startedAt: -1 }).limit(50);
}
