import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { HttpError, fieldError } from '../utils/HttpError.js';
import { isDuplicateKeyError } from '../utils/mongoErrors.js';

// Slow on purpose, to make stolen hashes expensive to crack. Tests skip the wait.
const BCRYPT_ROUNDS = env.isTest ? 4 : 12;
const TOKEN_LIFETIME = '7d';
const ALGORITHM = 'HS256';

// Compared against when the email is unknown, so both cases take equally long
// and response time does not reveal which emails have an account.
const DUMMY_HASH = bcrypt.hashSync('no-such-user', BCRYPT_ROUNDS);

export function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

function createSession(user) {
  const token = jwt.sign({ version: user.tokenVersion }, env.jwtSecret, {
    subject: user.id,
    expiresIn: TOKEN_LIFETIME,
    algorithm: ALGORITHM,
  });
  return { token, user };
}

/** Returns the user a token belongs to, or null if the token is no longer valid. */
export async function findUserByToken(token) {
  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret, { algorithms: [ALGORITHM] });
  } catch {
    return null;
  }
  const user = await User.findById(payload.sub);
  return user?.tokenVersion === payload.version ? user : null;
}

export async function needsSetup() {
  return !(await User.exists({}));
}

/** Creates the first account, which becomes the admin. Closed once any user exists. */
export async function registerFirstAdmin({ name, email, password }) {
  const closed = new HttpError(403, 'Sign-up is closed. Ask an admin to add you.');
  if (!(await needsSetup())) throw closed;

  const passwordHash = await hashPassword(password);
  try {
    const user = await User.create({ name, email, passwordHash, role: 'admin', bootstrap: true });
    return createSession(user);
  } catch (error) {
    // Someone else finished setup between the check above and this insert.
    if (isDuplicateKeyError(error)) throw closed;
    throw error;
  }
}

export async function login({ email, password }) {
  const user = await User.findOne({ email }).select('+passwordHash');
  const matches = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !matches) throw new HttpError(401, 'Wrong email or password.');
  return createSession(user);
}

/** Changes the password, signs out every other session and returns a fresh one. */
export async function changePassword(userId, { currentPassword, newPassword }) {
  const user = await User.findById(userId).select('+passwordHash');
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw fieldError('currentPassword', 'This is not your current password.');
  }
  user.passwordHash = await hashPassword(newPassword);
  user.tokenVersion += 1;
  await user.save();
  return createSession(user);
}
