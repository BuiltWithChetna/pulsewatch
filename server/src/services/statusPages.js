import { Monitor } from '../models/Monitor.js';
import { StatusPage } from '../models/StatusPage.js';
import { StatusUpdate } from '../models/StatusUpdate.js';
import { assertAllExist } from '../utils/assertAllExist.js';
import { HttpError } from '../utils/HttpError.js';

async function findPage(id) {
  const page = await StatusPage.findById(id);
  if (!page) throw new HttpError(404, 'Status page not found.');
  return page;
}

export function listStatusPages() {
  return StatusPage.find().sort({ title: 1 });
}

export async function getStatusPage(id) {
  const page = await findPage(id);
  const updates = await StatusUpdate.find({ page: id }).sort({ createdAt: -1 }).limit(100);
  return { page, updates };
}

export async function createStatusPage(fields) {
  await assertAllExist(Monitor, fields.monitors, 'monitors');
  return StatusPage.create(fields);
}

export async function updateStatusPage(id, fields) {
  const page = await findPage(id);
  page.set(fields);
  if (fields.monitors) await assertAllExist(Monitor, fields.monitors, 'monitors');
  return page.save();
}

export async function deleteStatusPage(id) {
  const { deletedCount } = await StatusPage.deleteOne({ _id: id });
  if (deletedCount === 0) throw new HttpError(404, 'Status page not found.');
  await StatusUpdate.deleteMany({ page: id });
}

export async function addStatusUpdate(pageId, fields) {
  await findPage(pageId);
  return StatusUpdate.create({ ...fields, page: pageId });
}

export async function editStatusUpdate(pageId, updateId, fields) {
  const update = await StatusUpdate.findOneAndUpdate({ _id: updateId, page: pageId }, fields, {
    returnDocument: 'after',
    runValidators: true,
  });
  if (!update) throw new HttpError(404, 'Status update not found.');
  return update;
}

export async function deleteStatusUpdate(pageId, updateId) {
  const { deletedCount } = await StatusUpdate.deleteOne({ _id: updateId, page: pageId });
  if (deletedCount === 0) throw new HttpError(404, 'Status update not found.');
}
