import { env, LOCAL_DB_PORT } from '../src/config/env.js';
import { isLocalMongoRunning, startLocalMongo } from './localMongo.js';

// Keeps the process alive so `npm run dev` does not think the database stopped.
function stayAlive() {
  setInterval(() => {}, 60_000);
}

if (!env.usesLocalDb) {
  console.log('MONGO_URI is set, so the local database is not needed.');
  stayAlive();
} else if (await isLocalMongoRunning()) {
  console.log(`Using the database already running on port ${LOCAL_DB_PORT}.`);
  stayAlive();
} else {
  console.log('Starting the local database (the first run downloads MongoDB)...');
  const mongo = await startLocalMongo();
  console.log(`Local database ready on port ${LOCAL_DB_PORT}. Data is kept in .data/`);

  const shutDown = async () => {
    await mongo.stop();
    process.exit(0);
  };
  process.once('SIGINT', shutDown);
  process.once('SIGTERM', shutDown);
}
