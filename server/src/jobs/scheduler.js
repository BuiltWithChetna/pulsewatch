import { Monitor } from '../models/Monitor.js';
import { runMonitor } from '../services/monitorRunner.js';

const TICK_MS = 5000;
const MAX_CONCURRENT_CHECKS = 10;

/**
 * Takes the monitor that has waited longest and, in the same atomic operation,
 * moves its next check into the future. No other worker can take it as well, so
 * several server processes can share one database without checking twice.
 */
export function claimDueMonitor(now = new Date()) {
  return Monitor.findOneAndUpdate(
    { paused: false, nextCheckAt: { $lte: now } },
    [{ $set: { nextCheckAt: { $add: [now, { $multiply: ['$intervalSec', 1000] }] } } }],
    // A pipeline update is needed to calculate from the monitor's own interval.
    { sort: { nextCheckAt: 1 }, returnDocument: 'after', updatePipeline: true },
  );
}

/** Runs due checks in the background, at most `maxConcurrent` at a time. */
export function createScheduler({
  run = runMonitor,
  tickMs = TICK_MS,
  maxConcurrent = MAX_CONCURRENT_CHECKS,
} = {}) {
  const inFlight = new Set();
  let timer = null;
  let claiming = false;
  let stopped = false;

  function startCheck(monitor) {
    const job = run(monitor)
      .catch((error) => console.error(`Check of monitor ${monitor.id} failed:`, error))
      .finally(() => {
        inFlight.delete(job);
        // A place is free, so look for waiting work without sitting out the tick.
        tick();
      });
    inFlight.add(job);
  }

  async function tick() {
    if (claiming || stopped) return;
    claiming = true;
    try {
      while (!stopped && inFlight.size < maxConcurrent) {
        const monitor = await claimDueMonitor();
        if (!monitor) break;
        startCheck(monitor);
      }
    } catch (error) {
      // For example a lost database connection. The next tick tries again.
      console.error('Could not look for due monitors:', error.message);
    } finally {
      claiming = false;
    }
  }

  return {
    tick,
    start() {
      timer = setInterval(tick, tickMs);
      timer.unref();
      tick();
    },
    /** Stops taking new work and waits for running checks to be recorded. */
    async stop() {
      stopped = true;
      clearInterval(timer);
      await Promise.all(inFlight);
    },
  };
}
