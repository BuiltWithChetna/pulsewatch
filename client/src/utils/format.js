const dateTimeFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});
const relativeFormat = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function formatDateTime(value) {
  return dateTimeFormat.format(new Date(value));
}

/** 'YYYY-MM-DD' as a readable date. Read as UTC, or it would shift in the Americas. */
export function formatDay(day) {
  return new Date(day).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
}

export function formatAgo(value) {
  if (!value) return 'never';
  const seconds = Math.round((new Date(value) - Date.now()) / 1000);
  const size = Math.abs(seconds);
  if (size < MINUTE) return relativeFormat.format(seconds, 'second');
  if (size < HOUR) return relativeFormat.format(Math.round(seconds / MINUTE), 'minute');
  if (size < DAY) return relativeFormat.format(Math.round(seconds / HOUR), 'hour');
  return relativeFormat.format(Math.round(seconds / DAY), 'day');
}

export function formatDuration(start, end = new Date()) {
  const seconds = Math.max(0, Math.round((new Date(end) - new Date(start)) / 1000));
  if (seconds < MINUTE) return `${seconds} s`;
  if (seconds < HOUR) return `${Math.floor(seconds / MINUTE)} min`;
  if (seconds < DAY) {
    return `${Math.floor(seconds / HOUR)} h ${Math.floor((seconds % HOUR) / MINUTE)} min`;
  }
  return `${Math.floor(seconds / DAY)} d ${Math.floor((seconds % DAY) / HOUR)} h`;
}

export function formatInterval(seconds) {
  if (seconds % HOUR === 0) return `${seconds / HOUR} h`;
  return seconds % MINUTE === 0 ? `${seconds / MINUTE} min` : `${seconds} s`;
}

export function formatUptime(percent) {
  return percent === null ? 'No data' : `${percent}%`;
}

export function formatLatency(ms) {
  return ms === null || ms === undefined ? 'No data' : `${ms.toLocaleString()} ms`;
}

export function daysUntil(value) {
  return Math.floor((new Date(value) - Date.now()) / (DAY * 1000));
}
