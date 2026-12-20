import { describe, test } from 'node:test';
import { expect } from 'expect';
import { User } from '../src/models/User.js';
import { PASSWORD, api, createAdmin, createMember, useTestDb } from './helpers.js';

useTestDb();

const newUser = { name: 'Eve', email: 'eve@example.com', password: PASSWORD };

describe('first-time setup', () => {
  test('the first user becomes admin, then sign-up closes', async () => {
    expect((await api.get('/api/auth/setup-status')).body).toEqual({ needsSetup: true });

    const first = await api.post('/api/auth/register').send(newUser);
    expect(first.status).toBe(201);
    expect(first.body.user).toMatchObject({ email: 'eve@example.com', role: 'admin' });
    expect(first.body.token).toEqual(expect.any(String));

    expect((await api.get('/api/auth/setup-status')).body).toEqual({ needsSetup: false });
    const second = await api
      .post('/api/auth/register')
      .send({ ...newUser, email: 'late@example.com' });
    expect(second.status).toBe(403);
  });

  test('simultaneous sign-ups create exactly one admin', async () => {
    const attempts = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        api.post('/api/auth/register').send({ ...newUser, email: `user${n}@example.com` }),
      ),
    );
    const statuses = attempts.map((res) => res.status).sort();
    expect(statuses).toEqual([201, 403, 403, 403, 403]);
    expect(await User.countDocuments()).toBe(1);
  });

  test('validation errors list every field', async () => {
    const res = await api
      .post('/api/auth/register')
      .send({ name: '', email: 'nope', password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.details.map((detail) => detail.path)).toEqual(['name', 'email', 'password']);
  });

  test('never returns the password hash', async () => {
    const { auth } = await createAdmin();
    const res = await api.get('/api/auth/me').set(auth);
    expect(Object.keys(res.body.user).sort()).toEqual([
      'createdAt',
      'email',
      'id',
      'name',
      'role',
      'updatedAt',
    ]);
  });
});

describe('login', () => {
  test('signs in whatever the case of the email', async () => {
    await createAdmin();
    const res = await api
      .post('/api/auth/login')
      .send({ email: 'ADA@Example.com', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.user.name).toBe('Ada Admin');
  });

  test('a wrong password and an unknown email look the same', async () => {
    await createAdmin();
    const wrongPassword = await api
      .post('/api/auth/login')
      .send({ email: 'ada@example.com', password: 'wrong-password' });
    const unknownEmail = await api
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'wrong-password' });
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
  });

  test('query operators are rejected instead of reaching the database', async () => {
    await createAdmin();
    const res = await api
      .post('/api/auth/login')
      .send({ email: { $ne: null }, password: { $ne: null } });
    expect(res.status).toBe(400);
  });

  test('protected routes need a valid token', async () => {
    expect((await api.get('/api/auth/me')).status).toBe(401);
    const forged = await api.get('/api/auth/me').set('Authorization', 'Bearer not.a.token');
    expect(forged.status).toBe(401);
  });

  test('changing the password signs out older sessions', async () => {
    const { auth } = await createAdmin();
    const wrong = await api
      .post('/api/auth/change-password')
      .set(auth)
      .send({ currentPassword: 'not-it', newPassword: 'another-good-password' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.details[0].path).toBe('currentPassword');

    const changed = await api
      .post('/api/auth/change-password')
      .set(auth)
      .send({ currentPassword: PASSWORD, newPassword: 'another-good-password' });
    expect(changed.status).toBe(200);

    expect((await api.get('/api/auth/me').set(auth)).status).toBe(401);
    const fresh = await api
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${changed.body.token}`);
    expect(fresh.status).toBe(200);
  });
});

describe('team management', () => {
  test('members cannot manage the team', async () => {
    const admin = await createAdmin();
    const member = await createMember(admin.auth);
    const { id } = member.user;

    const responses = await Promise.all([
      api.get('/api/users').set(member.auth),
      api.post('/api/users').set(member.auth).send(newUser),
      api.patch(`/api/users/${id}`).set(member.auth).send({ role: 'admin' }),
      api.delete(`/api/users/${id}`).set(member.auth),
    ]);
    expect(responses.map((res) => res.status)).toEqual([403, 403, 403, 403]);
  });

  test('a duplicate email is a 409 on the email field', async () => {
    const { auth } = await createAdmin();
    await createMember(auth);
    const res = await api
      .post('/api/users')
      .set(auth)
      .send({ ...newUser, email: 'max@example.com' });
    expect(res.status).toBe(409);
    expect(res.body.details[0].path).toBe('email');
  });

  test('the last admin cannot be demoted or deleted', async () => {
    const { auth, user } = await createAdmin();
    const demoted = await api.patch(`/api/users/${user.id}`).set(auth).send({ role: 'member' });
    const deleted = await api.delete(`/api/users/${user.id}`).set(auth);
    expect([demoted.status, deleted.status]).toEqual([409, 409]);
    expect(await User.countDocuments({ role: 'admin' })).toBe(1);
  });

  test('an admin can be removed while another admin remains', async () => {
    const admin = await createAdmin();
    const other = await createMember(admin.auth);
    await api.patch(`/api/users/${other.user.id}`).set(admin.auth).send({ role: 'admin' });
    const res = await api.delete(`/api/users/${admin.user.id}`).set(other.auth);
    expect(res.status).toBe(204);
  });

  test('a deleted member loses access immediately', async () => {
    const admin = await createAdmin();
    const member = await createMember(admin.auth);
    await api.delete(`/api/users/${member.user.id}`).set(admin.auth);
    expect((await api.get('/api/auth/me').set(member.auth)).status).toBe(401);
  });

  test('resetting a password signs that person out', async () => {
    const admin = await createAdmin();
    const member = await createMember(admin.auth);
    const res = await api
      .patch(`/api/users/${member.user.id}`)
      .set(admin.auth)
      .send({ password: 'temporary-password' });
    expect(res.status).toBe(200);
    expect((await api.get('/api/auth/me').set(member.auth)).status).toBe(401);
  });

  test('unknown ids are 404 and malformed ids are 400', async () => {
    const { auth } = await createAdmin();
    const unknown = await api.delete('/api/users/507f1f77bcf86cd799439011').set(auth);
    const malformed = await api.delete('/api/users/nope').set(auth);
    expect([unknown.status, malformed.status]).toEqual([404, 400]);
  });
});
