import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';

const MINUTE = 60 * 1000;

function createLimiter(options) {
  return rateLimit({
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => env.isTest,
    message: { error: 'Too many requests. Please wait a moment and try again.' },
    ...options,
  });
}

/** Slows down password guessing. Successful sign-ins are not counted. */
export const loginLimiter = createLimiter({
  windowMs: 15 * MINUTE,
  limit: 20,
  skipSuccessfulRequests: true,
});

/** The status page is open to everyone. */
export const publicLimiter = createLimiter({ windowMs: MINUTE, limit: 120 });

/** These make the server send requests elsewhere. Keyed by user, after requireAuth. */
export const outboundLimiter = createLimiter({
  windowMs: MINUTE,
  limit: 30,
  keyGenerator: (req) => req.user.id,
});
