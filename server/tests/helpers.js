import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { after, before, beforeEach } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import supertest from 'supertest';
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import mongoose from '../src/config/mongoose.js';

/**
 * Gives a test file its own empty database: MONGO_URI_TEST when set (CI),
 * otherwise a temporary local MongoDB. Data is cleared before every test.
 */
export function useTestDb() {
  let memoryServer;

  before(async () => {
    const dbName = `pulsewatch-test-${randomUUID()}`;
    let uri = process.env.MONGO_URI_TEST;
    if (!uri) {
      memoryServer = await MongoMemoryServer.create();
      uri = memoryServer.getUri();
    }
    const url = new URL(uri);
    url.pathname = `/${dbName}`;
    await connectDb(url.toString());
  });

  beforeEach(async () => {
    // deleteMany rather than dropDatabase: dropping would also remove the indexes.
    await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({})));
  });

  after(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
    await memoryServer?.stop();
  });
}

export const api = supertest(createApp());

export const PASSWORD = 'correct-horse-battery';

const bearer = (token) => ({ Authorization: `Bearer ${token}` });

/** Creates the first (admin) account and returns the header that signs requests in. */
export async function createAdmin() {
  const res = await api
    .post('/api/auth/register')
    .send({ name: 'Ada Admin', email: 'ada@example.com', password: PASSWORD });
  return { auth: bearer(res.body.token), user: res.body.user };
}

/** Adds a member through the API, as an admin would, and signs them in. */
export async function createMember(adminAuth, email = 'max@example.com') {
  await api
    .post('/api/users')
    .set(adminAuth)
    .send({ name: 'Max Member', email, password: PASSWORD });
  const res = await api.post('/api/auth/login').send({ email, password: PASSWORD });
  return { auth: bearer(res.body.token), user: res.body.user };
}

/** Starts a local HTTP server for checks and webhooks to talk to. */
export async function startServer(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  };
}
