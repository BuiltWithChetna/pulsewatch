import mongoose from '../config/mongoose.js';
import { CheckResult } from '../models/CheckResult.js';
import { DailyStat } from '../models/DailyStat.js';
import { Outage } from '../models/Outage.js';
import { DAY_MS, lastDays, lastHours } from '../utils/time.js';
import { findMonitor, listMonitors } from './monitors.js';

/*
 * Two sources: raw CheckResults for hourly detail, and the small DailyStat
 * rollups for anything measured in days. Checks made during maintenance are left
 * out of both.
 */

const CHART_HOURS = { '24h': 24, '7d': 7 * 24 };
const CHART_DAYS = 30;

/** Sums that every $group stage below needs. */
const CHECK_TOTALS = {
  checks: { $sum: 1 },
  okChecks: { $sum: { $cond: ['$ok', 1, 0] } },
  latencySum: { $sum: { $cond: ['$ok', '$latencyMs', 0] } },
};

/**
 * Uptime with two decimals, or null without any checks. Rounded down, so that
 * a single failure can never be displayed as a perfect 100%.
 */
export function uptimePercent({ checks, okChecks }) {
  return checks > 0 ? Math.floor((okChecks / checks) * 10_000) / 100 : null;
}

function averageLatency({ okChecks, latencySum }) {
  return okChecks > 0 ? Math.round(latencySum / okChecks) : null;
}

function addUp(rows) {
  const total = { checks: 0, okChecks: 0, latencySum: 0 };
  for (const row of rows) {
    total.checks += row.checks;
    total.okChecks += row.okChecks;
    total.latencySum += row.latencySum;
  }
  return total;
}

const NO_CHECKS = addUp([]);

/** Builds one chart point per bucket, including the empty ones. */
function toSeries(buckets, rowsByBucket) {
  return buckets.map((bucket) => {
    const row = rowsByBucket.get(bucket) ?? NO_CHECKS;
    return {
      t: bucket,
      checks: row.checks,
      uptime: uptimePercent(row),
      avgLatencyMs: averageLatency(row),
    };
  });
}

async function hourlyChart(monitorId, hours) {
  const starts = lastHours(hours);
  const rows = await CheckResult.aggregate([
    { $match: { monitor: monitorId, at: { $gte: starts[0] }, maintenance: false } },
    { $group: { _id: { $dateTrunc: { date: '$at', unit: 'hour' } }, ...CHECK_TOTALS } },
  ]);
  const byHour = new Map(rows.map((row) => [row._id.toISOString(), row]));
  return {
    total: addUp(rows),
    series: toSeries(
      starts.map((start) => start.toISOString()),
      byHour,
    ),
  };
}

/** Days follow the viewer's time zone, so "Monday" is their Monday. */
async function dailyChart(monitorId, timeZone) {
  const days = lastDays(CHART_DAYS, timeZone);
  const rows = await CheckResult.aggregate([
    {
      $match: {
        monitor: monitorId,
        at: { $gte: new Date(Date.now() - CHART_DAYS * DAY_MS) },
        maintenance: false,
      },
    },
    {
      $group: {
        _id: { $dateToString: { date: '$at', format: '%Y-%m-%d', timezone: timeZone } },
        ...CHECK_TOTALS,
      },
    },
  ]);
  return { total: addUp(rows), series: toSeries(days, new Map(rows.map((row) => [row._id, row]))) };
}

/** Everything the monitor detail page shows besides the raw checks. */
export async function getMonitorStats(id, { range, tz }) {
  const monitor = await findMonitor(id);
  const days = lastDays(30);

  // The 24 hour uptime is always shown, so that chart can be reused when selected.
  const lastDayChart = hourlyChart(monitor._id, CHART_HOURS['24h']);
  const charts = {
    '24h': () => lastDayChart,
    '7d': () => hourlyChart(monitor._id, CHART_HOURS['7d']),
    '30d': () => dailyChart(monitor._id, tz),
  };
  const [chart, lastDay, dailyStats] = await Promise.all([
    charts[range](),
    lastDayChart,
    DailyStat.find({ monitor: id, day: { $gte: days[0] } }).lean(),
  ]);
  const lastWeek = dailyStats.filter((stat) => stat.day >= days.at(-7));

  return {
    range,
    uptime: {
      '24h': uptimePercent(lastDay.total),
      '7d': uptimePercent(addUp(lastWeek)),
      '30d': uptimePercent(addUp(dailyStats)),
    },
    checks: chart.total.checks,
    avgLatencyMs: averageLatency(chart.total),
    series: chart.series,
  };
}

/** All monitors with their last 24 hours, plus totals for the top of the page. */
export async function getDashboard() {
  const hours = lastHours(24);
  const [monitors, rows, activeOutages] = await Promise.all([
    listMonitors(),
    // One query for every monitor, however many there are.
    CheckResult.aggregate([
      { $match: { at: { $gte: hours[0] }, maintenance: false } },
      {
        $group: {
          _id: { monitor: '$monitor', hour: { $dateTrunc: { date: '$at', unit: 'hour' } } },
          ...CHECK_TOTALS,
        },
      },
    ]),
    Outage.find({ open: true }).sort({ startedAt: -1 }).populate('monitor', 'name'),
  ]);

  const rowsByMonitor = Map.groupBy(rows, (row) => row._id.monitor.toString());
  const hourKeys = hours.map((hour) => hour.toISOString());
  const statuses = { up: 0, down: 0, pending: 0, paused: 0, maintenance: 0 };

  const monitorsWithStats = monitors.map((monitor) => {
    statuses[monitor.status] += 1;
    const monitorRows = rowsByMonitor.get(monitor.id) ?? [];
    const byHour = new Map(monitorRows.map((row) => [row._id.hour.toISOString(), row]));
    return {
      ...monitor,
      uptime24h: uptimePercent(addUp(monitorRows)),
      latency24h: toSeries(hourKeys, byHour).map((point) => point.avgLatencyMs),
    };
  });

  return {
    summary: { total: monitors.length, ...statuses, avgLatencyMs: averageLatency(addUp(rows)) },
    activeOutages,
    monitors: monitorsWithStats,
  };
}

/**
 * The bars on a status page: one entry per UTC day for each monitor.
 *
 * @returns {Promise<Map<string, {uptime: number|null, days: {day: string, uptime: number|null}[]}>>}
 */
export async function getDailyUptime(monitorIds, dayCount) {
  const days = lastDays(dayCount);
  const stats = await DailyStat.aggregate([
    {
      $match: {
        monitor: { $in: monitorIds.map((id) => new mongoose.Types.ObjectId(id)) },
        day: { $gte: days[0] },
      },
    },
    {
      $group: {
        _id: '$monitor',
        days: {
          $push: {
            day: '$day',
            checks: '$checks',
            okChecks: '$okChecks',
            latencySum: '$latencySum',
          },
        },
      },
    },
  ]);
  const statsByMonitor = new Map(stats.map((entry) => [entry._id.toString(), entry.days]));

  return new Map(
    monitorIds.map((id) => {
      const rows = statsByMonitor.get(id) ?? [];
      const byDay = new Map(rows.map((row) => [row.day, row]));
      return [
        id,
        {
          uptime: uptimePercent(addUp(rows)),
          days: days.map((day) => ({ day, uptime: uptimePercent(byDay.get(day) ?? NO_CHECKS) })),
        },
      ];
    }),
  );
}
