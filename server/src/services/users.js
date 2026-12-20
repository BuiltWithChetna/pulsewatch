import { User } from '../models/User.js';
import { HttpError } from '../utils/HttpError.js';
import { hashPassword } from './auth.js';

export function listUsers() {
  return User.find().sort({ createdAt: 1 });
}

export async function createUser({ password, ...fields }) {
  return User.create({ ...fields, passwordHash: await hashPassword(password) });
}

async function getUser(id) {
  const user = await User.findById(id);
  if (!user) throw new HttpError(404, 'User not found.');
  return user;
}

/**
 * Takes away admin rights, then checks that an admin is left and undoes it if
 * not. Checking afterwards matters: if two admins demote each other at the same
 * time, a check made beforehand would let both through.
 */
async function revokeAdmin(user) {
  await User.updateOne({ _id: user.id }, { role: 'member' });
  if (await User.exists({ role: 'admin' })) return;
  await User.updateOne({ _id: user.id }, { role: 'admin' });
  throw new HttpError(409, 'There must be at least one admin.');
}

export async function updateUser(id, { password, role, ...fields }) {
  const user = await getUser(id);
  if (role === 'member' && user.role === 'admin') await revokeAdmin(user);

  const update = { $set: { ...fields } };
  if (role) update.$set.role = role;
  if (password) {
    update.$set.passwordHash = await hashPassword(password);
    update.$inc = { tokenVersion: 1 };
  }
  return User.findByIdAndUpdate(id, update, { returnDocument: 'after', runValidators: true });
}

export async function deleteUser(id) {
  const user = await getUser(id);
  if (user.role === 'admin') await revokeAdmin(user);
  await User.deleteOne({ _id: id });
}
