import { CheckResult } from '../models/CheckResult.js';
import { DailyStat } from '../models/DailyStat.js';
import { Monitor } from '../models/Monitor.js';
import { Outage } from '../models/Outage.js';
import { isDuplicateKeyError } from '../utils/mongoErrors.js';
import { isUnderMaintenance } from './maintenance.js';

/*
 * Decides when a monitor changes between up and down.
 *
 *   pending/up --(failThreshold failures in a row)--> down, opens an Outage
 *   pending/down --(recoverThreshold successes in a row)--> up, closes it
 *
 * Several checks may finish at once, possibly in different server processes.
 * Every step is therefore a single atomic database operation, and whoever
 * creates or closes the Outage document is the one who reports the change.
 */

/** The monitor update for one check. Failures during maintenance are not counted. */
function monitorUpdate(result, inMaintenance) {
  const update = {
    $set: { lastCheckedAt: result.at, lastLatencyMs: result.latencyMs, lastError: result.error },
  };
  if (result.ok) {
    update.$set.consecutiveFails = 0;
    update.$inc = { consecutiveOks: 1 };
    update.$unset = { failingSince: 1 };
  } else if (!inMaintenance) {
    update.$set.consecutiveOks = 0;
    update.$inc = { consecutiveFails: 1 };
    // $min also sets a missing field, so this keeps the time of the first failure.
    update.$min = { failingSince: result.at };
  }
  return update;
}

async function addToDailyStat(monitorId, result) {
  const key = { monitor: monitorId, day: result.at.toISOString().slice(0, 10) };
  const increment = {
    $inc: {
      checks: 1,
      okChecks: result.ok ? 1 : 0,
      latencySum: result.ok ? result.latencyMs : 0,
    },
  };
  try {
    await DailyStat.updateOne(key, increment, { upsert: true });
  } catch (error) {
    // Two first-of-the-day checks both tried to create the document. It exists now.
    if (!isDuplicateKeyError(error)) throw error;
    await DailyStat.updateOne(key, increment);
  }
}

async function saveHistory(monitorId, result, inMaintenance) {
  await CheckResult.create({ ...result, monitor: monitorId, maintenance: inMaintenance });
  if (!inMaintenance) await addToDailyStat(monitorId, result);
}

async function markDown(monitor, result) {
  if (monitor.state === 'down') {
    await Outage.updateOne({ monitor: monitor.id, open: true }, { $inc: { failedChecks: 1 } });
    return null;
  }

  // The outage comes first. If the process dies before the monitor is updated,
  // the next failure gets the duplicate error here and repairs the state below.
  let outage = null;
  try {
    outage = await Outage.create({
      monitor: monitor.id,
      startedAt: monitor.failingSince,
      firstError: result.error,
      failedChecks: monitor.consecutiveFails,
      open: true,
    });
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
  }

  const { matchedCount } = await Monitor.updateOne(
    { _id: monitor.id, paused: false },
    { state: 'down' },
  );
  if (matchedCount === 0) {
    // Paused or deleted while this check was running.
    if (outage) await outage.deleteOne();
    return null;
  }
  return outage && { type: 'down', monitor, outage };
}

async function markUp(monitor, result) {
  const outage = await Outage.findOneAndUpdate(
    { monitor: monitor.id, open: true },
    { $set: { resolvedAt: result.at }, $unset: { open: 1 } },
    { returnDocument: 'after' },
  );
  await Monitor.updateOne({ _id: monitor.id, paused: false }, { state: 'up' });
  return outage && { type: 'recovered', monitor, outage };
}

/**
 * Stores a check result and applies it to the monitor.
 *
 * @returns {Promise<{type: 'down'|'recovered', monitor: object, outage: object}|null>}
 *   the change to notify people about, or null when there is none
 */
export async function recordCheck(monitorId, result) {
  const inMaintenance = await isUnderMaintenance(monitorId, result.at);
  const monitor = await Monitor.findOneAndUpdate(
    { _id: monitorId, paused: false },
    monitorUpdate(result, inMaintenance),
    { returnDocument: 'after' },
  );
  // Paused or deleted while the check was running: the result no longer matters.
  if (!monitor) return null;

  await saveHistory(monitorId, result, inMaintenance);

  if (result.ok) {
    // Also runs once at exactly the threshold when the state is already "up", to
    // close an outage left open by a crash between the two steps of markDown.
    const { consecutiveOks, recoverThreshold, state } = monitor;
    const recovered =
      consecutiveOks === recoverThreshold || (consecutiveOks > recoverThreshold && state !== 'up');
    return recovered ? markUp(monitor, result) : null;
  }
  const failed = !inMaintenance && monitor.consecutiveFails >= monitor.failThreshold;
  return failed ? markDown(monitor, result) : null;
}
