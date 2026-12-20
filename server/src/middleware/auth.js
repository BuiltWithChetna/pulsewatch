import { findUserByToken } from '../services/auth.js';
import { HttpError } from '../utils/HttpError.js';

/**
 * Loads the user from the database on every request, so deleting someone or
 * changing their role takes effect immediately instead of when the token expires.
 */
export async function requireAuth(req, _res, next) {
  const [scheme, token] = (req.get('authorization') ?? '').split(' ');
  const user = scheme === 'Bearer' && token ? await findUserByToken(token) : null;
  if (!user) throw new HttpError(401, 'Please sign in.');
  req.user = user;
  next();
}

/** Use after requireAuth. */
export function requireAdmin(req, _res, next) {
  if (req.user.role !== 'admin') {
    throw new HttpError(403, 'Only an admin can do this.');
  }
  next();
}
