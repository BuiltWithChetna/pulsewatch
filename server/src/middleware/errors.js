import { HttpError } from '../utils/HttpError.js';
import { isDuplicateKeyError } from '../utils/mongoErrors.js';

export function apiNotFound(req, _res, next) {
  next(new HttpError(404, `No such endpoint: ${req.method} ${req.originalUrl.split('?')[0]}`));
}

/** Translates library errors into HttpErrors. Returns null for anything unexpected. */
function toHttpError(error) {
  if (error instanceof HttpError) return error;
  if (error.type === 'entity.parse.failed') {
    return new HttpError(400, 'The request body is not valid JSON.');
  }
  if (error.type === 'entity.too.large') {
    return new HttpError(413, 'The request body is too large.');
  }
  if (isDuplicateKeyError(error)) {
    const path = Object.keys(error.keyPattern ?? {})[0] ?? '';
    const message = 'This value is already in use.';
    return new HttpError(409, message, path ? [{ path, message }] : undefined);
  }
  if (error.name === 'VersionError') {
    return new HttpError(409, 'Someone else just changed this. Reload the page and try again.');
  }
  // Other request problems raised by Express itself, such as a malformed %-escape.
  if (error.status >= 400 && error.status < 500) {
    return new HttpError(error.status, 'The request could not be understood.');
  }
  return null;
}

/** The single place where errors become responses: { error, details? }. */
// Express recognises error handlers by their four parameters.
export function errorHandler(error, _req, res, next) {
  if (res.headersSent) {
    next(error);
    return;
  }

  const known = toHttpError(error);
  if (!known) {
    console.error(error);
    res.status(500).json({ error: 'Something went wrong on our side.' });
    return;
  }

  const body = { error: known.message };
  if (known.details) body.details = known.details;
  res.status(known.status).json(body);
}
