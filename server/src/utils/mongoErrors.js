const DUPLICATE_KEY = 11000;

/** True when a write was refused by a unique index. */
export function isDuplicateKeyError(error) {
  return error?.code === DUPLICATE_KEY;
}
