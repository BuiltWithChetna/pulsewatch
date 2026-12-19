import { describe, test } from 'node:test';
import { expect } from 'expect';
import { parseEnv } from '../src/config/env.js';
import { api, useTestDb } from './helpers.js';

useTestDb();

describe('health and errors', () => {
  test('reports a connected database', async () => {
    const res = await api.get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', database: 'connected' });
  });

  test('unknown API paths return a JSON 404', async () => {
    const res = await api.get('/api/nope?x=1');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'No such endpoint: GET /api/nope' });
  });

  test('malformed JSON returns 400', async () => {
    const res = await api
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{"broken":');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'The request body is not valid JSON.' });
  });

  test('an oversized body returns 413', async () => {
    const res = await api.post('/api/health').send({ text: 'x'.repeat(150_000) });
    expect(res.status).toBe(413);
    expect(res.body.error).toMatch(/too large/);
  });
});

describe('configuration', () => {
  const production = {
    NODE_ENV: 'production',
    MONGO_URI: 'mongodb://db/pulsewatch',
    JWT_SECRET: 'a'.repeat(32),
  };

  test('production needs a database and a strong secret', () => {
    expect(() => parseEnv({ ...production, MONGO_URI: '' })).toThrow(/MONGO_URI/);
    expect(() => parseEnv({ ...production, JWT_SECRET: '' })).toThrow(/JWT_SECRET/);
    expect(() => parseEnv({ ...production, JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
    expect(parseEnv(production).isProduction).toBe(true);
  });

  test('development works with no configuration at all', () => {
    const settings = parseEnv({});
    expect(settings.usesLocalDb).toBe(true);
    expect(settings.port).toBe(4000);
  });

  test('a bad value is named in the error', () => {
    expect(() => parseEnv({ PORT: 'abc' })).toThrow(/PORT/);
  });
});
