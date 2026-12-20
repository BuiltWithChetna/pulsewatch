import { createApp } from './app.js';
import { connectDb, disconnectDb } from './config/db.js';
import { env } from './config/env.js';
import { createScheduler } from './jobs/scheduler.js';
import { flushNotifications } from './services/notifier.js';

// Long enough for the first `npm run dev` to download MongoDB.
const DEV_DB_WAIT_MS = 10 * 60 * 1000;

const app = createApp();
await connectDb(env.mongoUri, { retryForMs: env.isProduction ? 0 : DEV_DB_WAIT_MS });

const scheduler = createScheduler();
const server = app.listen(env.port, (error) => {
  if (error) throw error;
  console.log(`PulseWatch API listening on http://localhost:${server.address().port}`);
  scheduler.start();
});

let shuttingDown = false;
async function shutDown() {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('Shutting down...');
  server.close();
  // Running checks still need the database, so it is closed last.
  await scheduler.stop();
  await flushNotifications();
  await disconnectDb();
  process.exit(0);
}

process.on('SIGINT', shutDown);
process.on('SIGTERM', shutDown);
