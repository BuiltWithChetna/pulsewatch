import { z } from 'zod';
import { ROLES } from '../../models/User.js';

const name = z.string().trim().min(1, 'Enter a name').max(80, 'Use at most 80 characters');
const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'This email is too long')
  .pipe(z.email('Enter a valid email address'));

// bcrypt only looks at the first 72 bytes, so anything longer would be silently cut.
const password = z
  .string()
  .min(8, 'Use at least 8 characters')
  .refine((value) => Buffer.byteLength(value) <= 72, 'Use at most 72 characters');

const role = z.enum(ROLES, 'Choose a role');

export const registerBody = z.object({ name, email, password });

export const loginBody = z.object({
  email: z.string().trim().toLowerCase().min(1, 'Enter your email').max(254),
  password: z.string().min(1, 'Enter your password').max(200),
});

export const changePasswordBody = z.object({
  currentPassword: z.string().min(1, 'Enter your current password').max(200),
  newPassword: password,
});

export const createUserBody = z.object({ name, email, password, role: role.default('member') });

export const updateUserBody = z
  .object({ name, role, password })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to change');
