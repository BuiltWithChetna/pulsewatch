import { Maintenance } from '../models/Maintenance.js';
import { Monitor } from '../models/Monitor.js';
import { assertAllExist } from '../utils/assertAllExist.js';
import { HttpError, fieldError } from '../utils/HttpError.js';

const activeAt = (date) => ({ startsAt: { $lte: date }, endsAt: { $gt: date } });

export async function isUnderMaintenance(monitorId, at = new Date()) {
  return Boolean(await Maintenance.exists({ monitors: monitorId, ...activeAt(at) }));
}

/** Ids (as strings) of every monitor inside a maintenance window right now. */
export async function monitorsUnderMaintenance() {
  const ids = await Maintenance.distinct('monitors', activeAt(new Date()));
  return new Set(ids.map(String));
}

export function listMaintenance() {
  return Maintenance.find().sort({ startsAt: -1 }).limit(100).populate('monitors', 'name');
}

export async function createMaintenance(fields, userId) {
  if (fields.endsAt <= fields.startsAt) {
    throw fieldError('endsAt', 'The end must be after the start.');
  }
  if (fields.endsAt <= new Date()) {
    throw fieldError('endsAt', 'The end must be in the future.');
  }
  await assertAllExist(Monitor, fields.monitors, 'monitors');
  const maintenance = await Maintenance.create({ ...fields, createdBy: userId });
  return maintenance.populate('monitors', 'name');
}

/** Deleting a window that is in progress ends it immediately. */
export async function deleteMaintenance(id) {
  const { deletedCount } = await Maintenance.deleteOne({ _id: id });
  if (deletedCount === 0) throw new HttpError(404, 'Maintenance window not found.');
}
