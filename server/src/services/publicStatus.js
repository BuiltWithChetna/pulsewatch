import { Maintenance } from '../models/Maintenance.js';
import { Monitor } from '../models/Monitor.js';
import { StatusPage } from '../models/StatusPage.js';
import { StatusUpdate } from '../models/StatusUpdate.js';
import { HttpError } from '../utils/HttpError.js';
import { DAY_MS } from '../utils/time.js';
import { monitorsUnderMaintenance } from './maintenance.js';
import { presentMonitor } from './monitors.js';
import { getDailyUptime } from './stats.js';

/*
 * The only data visitors without an account can read. Everything here names the
 * fields it returns one by one, so a field added to a model stays private until
 * someone adds it here on purpose.
 */

const HISTORY_DAYS = 90;
const PAST_UPDATES_DAYS = 30;
const UPCOMING_MAINTENANCE_DAYS = 14;

/** Sums up the page in one word. Paused and new monitors have no say. */
function overallStatus(statuses) {
  const known = statuses.filter((status) => !['paused', 'pending'].includes(status));
  if (known.length === 0) return 'unknown';
  const down = known.filter((status) => status === 'down').length;
  if (down === known.length) return 'major_outage';
  if (down > 0) return 'partial_outage';
  return known.includes('maintenance') ? 'maintenance' : 'operational';
}

const publicUpdate = ({ title, message, phase, createdAt, updatedAt }) => ({
  title,
  message,
  phase,
  createdAt,
  updatedAt,
});

async function findMaintenance(monitors) {
  const now = Date.now();
  const nameById = new Map(monitors.map((monitor) => [monitor.id, monitor.name]));
  const windows = await Maintenance.find({
    monitors: { $in: [...nameById.keys()] },
    endsAt: { $gt: new Date(now) },
    startsAt: { $lt: new Date(now + UPCOMING_MAINTENANCE_DAYS * DAY_MS) },
  }).sort({ startsAt: 1 });

  return windows.map(({ startsAt, endsAt, note, monitors: affected }) => ({
    startsAt,
    endsAt,
    note,
    // A window may include monitors that are not on this page. Those stay unnamed.
    monitors: affected.map((id) => nameById.get(id.toString())).filter(Boolean),
  }));
}

export async function getPublicStatus(slug) {
  const page = await StatusPage.findOne({ slug, published: true });
  if (!page) throw new HttpError(404, 'Status page not found.');

  const found = await Monitor.find({ _id: { $in: page.monitors } });
  const monitorById = new Map(found.map((monitor) => [monitor.id, monitor]));
  const monitors = page.monitors.map((id) => monitorById.get(id.toString())).filter(Boolean);

  const [history, inMaintenance, maintenance, updates] = await Promise.all([
    getDailyUptime(
      monitors.map((monitor) => monitor.id),
      HISTORY_DAYS,
    ),
    monitorsUnderMaintenance(),
    findMaintenance(monitors),
    StatusUpdate.find({
      page: page.id,
      $or: [
        { phase: { $ne: 'resolved' } },
        { updatedAt: { $gte: new Date(Date.now() - PAST_UPDATES_DAYS * DAY_MS) } },
      ],
    }).sort({ createdAt: -1 }),
  ]);

  const publicMonitors = monitors.map((monitor) => ({
    name: monitor.name,
    status: presentMonitor(monitor, inMaintenance.has(monitor.id)).status,
    ...history.get(monitor.id),
  }));

  return {
    title: page.title,
    description: page.description,
    overall: overallStatus(publicMonitors.map((monitor) => monitor.status)),
    monitors: publicMonitors,
    maintenance,
    activeUpdates: updates.filter(({ phase }) => phase !== 'resolved').map(publicUpdate),
    pastUpdates: updates.filter(({ phase }) => phase === 'resolved').map(publicUpdate),
    generatedAt: new Date(),
  };
}
