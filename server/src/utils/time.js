export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

/** Returns the standard spelling of a time zone, or null if there is no such zone. */
export function normalizeTimeZone(name) {
  try {
    return new Intl.DateTimeFormat('en', { timeZone: name }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/** The calendar date in a time zone, as 'YYYY-MM-DD'. */
export function dayKey(date, timeZone = 'UTC') {
  // The en-CA locale happens to write dates in exactly this format.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/** The last `count` calendar dates, oldest first, ending today. */
export function lastDays(count, timeZone = 'UTC', now = new Date()) {
  // Counting back from a UTC midnight is safe: UTC has no daylight saving time.
  const today = Date.parse(dayKey(now, timeZone));
  return Array.from({ length: count }, (_, index) =>
    dayKey(new Date(today - (count - 1 - index) * DAY_MS)),
  );
}

/** The starts of the last `count` hours, oldest first, ending with the current hour. */
export function lastHours(count, now = new Date()) {
  const currentHour = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
  return Array.from(
    { length: count },
    (_, index) => new Date(currentHour - (count - 1 - index) * HOUR_MS),
  );
}
