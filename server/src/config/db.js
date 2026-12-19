import { setTimeout as sleep } from 'node:timers/promises';
import mongoose from './mongoose.js';

/**
 * Connects and waits until every index exists. The unique indexes are part of
 * the app's logic (one open outage per monitor), so nothing may run before them.
 *
 * `retryForMs` lets `npm run dev` wait for the local database, which is started
 * at the same time and is downloaded on the very first run.
 */
export async function connectDb(uri, { retryForMs = 0 } = {}) {
  const deadline = Date.now() + retryForMs;

  for (;;) {
    try {
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
      break;
    } catch (error) {
      if (Date.now() >= deadline) throw error;
      console.log('Waiting for MongoDB...');
      await sleep(2000);
    }
  }

  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
}

export async function disconnectDb() {
  await mongoose.disconnect();
}
