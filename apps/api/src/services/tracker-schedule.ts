/**
 * The weekly GPS distance job runs every Monday at 09:15 in the server's
 * local time (see scheduler.ts, node-cron without a timezone). These helpers
 * mirror that schedule so the mini app can show when the next pull happens.
 */
export const TRACKER_SYNC_WEEKDAY = 1; // Monday
export const TRACKER_SYNC_HOUR = 9;
export const TRACKER_SYNC_MINUTE = 15;
export const TRACKER_SYNC_CRON = `${TRACKER_SYNC_MINUTE} ${TRACKER_SYNC_HOUR} * * ${TRACKER_SYNC_WEEKDAY}`;

/** Next run strictly after `now`, in server local time. */
export function nextTrackerSync(now = new Date()): Date {
  const next = new Date(now);
  next.setHours(TRACKER_SYNC_HOUR, TRACKER_SYNC_MINUTE, 0, 0);
  const daysAhead = (TRACKER_SYNC_WEEKDAY - next.getDay() + 7) % 7;
  next.setDate(next.getDate() + daysAhead);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 7);
  return next;
}

export function trackerSyncSchedule(now = new Date()): { nextSyncAt: string; previousSyncAt: string } {
  const next = nextTrackerSync(now);
  const prev = new Date(next);
  prev.setDate(prev.getDate() - 7);
  return { nextSyncAt: next.toISOString(), previousSyncAt: prev.toISOString() };
}
