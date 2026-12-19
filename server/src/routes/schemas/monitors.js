import { z } from 'zod';
import { objectId } from '../../middleware/validate.js';
import { METHODS } from '../../models/Monitor.js';
import { normalizeTimeZone } from '../../utils/time.js';
import { httpUrl, requiredName } from './common.js';

const MANAGED_HEADERS = ['host', 'connection', 'content-length', 'transfer-encoding', 'upgrade'];

const header = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/, 'Enter a valid header name')
    .max(100, 'Use at most 100 characters')
    .refine((name) => !MANAGED_HEADERS.includes(name.toLowerCase()), 'This header is set for you'),
  value: z
    .string()
    .max(2000, 'Use at most 2000 characters')
    // The mask for a saved value contains bullets, which no real header can.
    .regex(/^[\t\x20-\x7e\xa0-\xff•]*$/, 'This value has characters a header cannot contain'),
});

const headers = z
  .array(header)
  .max(20, 'Use at most 20 headers')
  .refine(
    (list) => new Set(list.map(({ name }) => name.toLowerCase())).size === list.length,
    'Each header can only be used once',
  );

const wholeNumber = (min, max, unit = '') =>
  z
    .number('Enter a number')
    .int('Enter a whole number')
    .min(min, `Use at least ${min}${unit}`)
    .max(max, `Use at most ${max}${unit}`);

const statusCode = wholeNumber(100, 599);

const monitorFields = z.object({
  name: requiredName,
  url: httpUrl,
  method: z.enum(METHODS, 'Choose a method'),
  headers,
  expectedStatus: z.object({ min: statusCode, max: statusCode }),
  keyword: z.string().max(200, 'Use at most 200 characters'),
  intervalSec: wholeNumber(30, 3600, ' seconds'),
  timeoutMs: wholeNumber(1000, 30_000, ' ms'),
  failThreshold: wholeNumber(1, 10),
  recoverThreshold: wholeNumber(1, 10),
  tags: z
    .array(z.string().trim().min(1).max(30, 'Use at most 30 characters per tag'))
    .max(10, 'Use at most 10 tags')
    .transform((tags) => [...new Set(tags)]),
  channels: z.array(objectId).max(20, 'Use at most 20 channels'),
});

// Defaults live in the Monitor model, so a PATCH never resets a field to one.
export const createMonitorBody = monitorFields.partial().required({ name: true, url: true });
export const updateMonitorBody = monitorFields.partial();

export const statsQuery = z.object({
  range: z.enum(['24h', '7d', '30d'], 'Use 24h, 7d or 30d').default('24h'),
  tz: z
    .string()
    .max(60)
    .default('UTC')
    .transform(normalizeTimeZone)
    .refine((zone) => zone !== null, 'Unknown time zone'),
});

export const listChecksQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  before: z.string().max(100).optional(),
});
