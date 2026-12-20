import { connectDb, disconnectDb } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import mongoose from '../src/config/mongoose.js';
import { User } from '../src/models/User.js';
import { DEMO_ADMIN, DEMO_MEMBER, DEMO_PASSWORD, addDemoData } from './demoData.js';
import { isLocalMongoRunning, startLocalMongo } from './localMongo.js';

if (env.isProduction) {
  console.error('The demo accounts have a public password, so they are never added in production.');
  process.exit(1);
}

// Works both while `npm run dev` is running and on its own.
const needsLocalDb = env.usesLocalDb && !(await isLocalMongoRunning());
const localMongo = needsLocalDb ? await startLocalMongo() : null;

try {
  await connectDb(env.mongoUri);
  const hasData = await User.exists({});

  if (hasData && !process.argv.includes('--reset')) {
    console.log('The database already has data, so nothing was changed.');
    console.log('To delete everything and start again: npm run seed -- --reset');
  } else {
    // deleteMany keeps the indexes, which dropping the database would remove.
    await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({})));
    await addDemoData();
    console.log('Demo data added. Start the app with: npm run demo');
    console.log(`Admin:  ${DEMO_ADMIN} / ${DEMO_PASSWORD}`);
    console.log(`Member: ${DEMO_MEMBER} / ${DEMO_PASSWORD}`);
  }
} finally {
  await disconnectDb();
  await localMongo?.stop();
}
