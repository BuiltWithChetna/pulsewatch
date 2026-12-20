import { fieldError } from './HttpError.js';

/** Throws a field error unless every id belongs to an existing document. */
export async function assertAllExist(Model, ids, path) {
  const uniqueIds = [...new Set(ids.map(String))];
  const found = await Model.countDocuments({ _id: { $in: uniqueIds } });
  if (found !== uniqueIds.length) {
    throw fieldError(path, `At least one selected ${Model.modelName.toLowerCase()} no longer exists.`);
  }
}
