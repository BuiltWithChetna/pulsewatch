import { mkdir } from 'node:fs/promises';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { LOCAL_DB_PORT } from '../src/config/env.js';

const DATA_DIR = fileURLToPath(new URL('../../.data/mongo', import.meta.url));

/** True when something already listens on the local database port. */
export function isLocalMongoRunning() {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port: LOCAL_DB_PORT });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

/**
 * Starts a real mongod. Despite the package name, the data is written to .data/
 * and survives restarts. The binary is downloaded once and then cached.
 */
export async function startLocalMongo() {
  await mkdir(DATA_DIR, { recursive: true });
  const server = await MongoMemoryServer.create({
    instance: {
      port: LOCAL_DB_PORT,
      ip: '127.0.0.1',
      dbPath: DATA_DIR,
      storageEngine: 'wiredTiger',
    },
  });
  return {
    // doCleanup: false keeps the data folder.
    stop: () => server.stop({ doCleanup: false }),
  };
}
