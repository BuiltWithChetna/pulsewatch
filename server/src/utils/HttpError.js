/** An error whose status and message are safe to send to the client. */
export class HttpError extends Error {
  /** @param {{path: string, message: string}[]} [details] field-level problems for forms */
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

/** A 400 that points at one form field. */
export function fieldError(path, message) {
  return new HttpError(400, 'Please check the highlighted fields.', [{ path, message }]);
}
