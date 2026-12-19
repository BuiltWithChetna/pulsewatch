import { z } from 'zod';
import { HttpError } from '../utils/HttpError.js';

export const objectId = z.string().regex(/^[0-9a-f]{24}$/i, 'Invalid id');
export const idParams = z.object({ id: objectId });

/**
 * Checks the request against zod schemas and puts the parsed values on
 * `req.valid`. Handlers read only from there, never from the raw request.
 *
 * @param {{params?: z.ZodType, query?: z.ZodType, body?: z.ZodType}} schemas
 */
export function validate(schemas) {
  return (req, _res, next) => {
    const valid = {};
    const details = [];

    for (const [part, schema] of Object.entries(schemas)) {
      const parsed = schema.safeParse(req[part] ?? {});
      if (parsed.success) {
        valid[part] = parsed.data;
      } else {
        for (const issue of parsed.error.issues) {
          details.push({ path: issue.path.join('.'), message: issue.message });
        }
      }
    }

    if (details.length > 0) {
      next(new HttpError(400, 'Please check the highlighted fields.', details));
      return;
    }
    req.valid = valid;
    next();
  };
}
