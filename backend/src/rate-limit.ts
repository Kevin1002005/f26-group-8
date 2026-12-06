// rate-limit.ts: a small "at most N times per hour" counter, so one account can't flood us
// (decision D25: posting listings now, reports and the Apply counter later). No new package: it's a
// list of times per key, kept in this server's memory.
//
// How to use it (key = what's being counted, usually the action and the account's id):
//     if (!limit(`new-listing:${me}`, 30, HOUR)) return res.status(429).json({ error: '...' });
// limit() says true ("go ahead", and counts this one) or false ("too many": nothing is counted).
//
// Two things to know, on purpose (it's a small app on one server):
//   - it starts empty whenever the server restarts (a deploy, or Render waking it up), so someone
//     gets a fresh allowance then. That's fine: it's here to stop a flood, not to bill anyone
//   - it's per server: if we ever ran two copies of the backend, each would count on its own.
//     Then this would have to move into the database
// No imports on purpose: it's plain code, easy to test (rate-limit.test.ts).

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

// key -> the times (Date.now()) it was allowed, oldest first, only the ones still inside its window
const seen = new Map<string, number[]>();

// once there are this many keys, the ones with nothing left inside their window are thrown away,
// so the map can't grow forever on a server that runs for weeks
const TIDY_AT = 10000;

// true if `key` has been allowed fewer than `max` times in the last `windowMs` milliseconds
// (and then this time is counted too); false if it's at the limit (nothing is counted)
export function limit(key: string, max: number, windowMs: number, now = Date.now()): boolean {
  const times = (seen.get(key) ?? []).filter((time) => time > now - windowMs);
  if (times.length >= max) {
    seen.set(key, times);
    return false;
  }
  times.push(now);
  seen.set(key, times);
  if (seen.size > TIDY_AT) tidy(now, windowMs);
  return true;
}

// throws away keys with nothing inside the window. (windowMs is the window of the call that
// noticed the map was big; a key from a longer window could be forgotten a bit early, which only
// ever lets someone through, never blocks them)
function tidy(now: number, windowMs: number) {
  for (const [key, times] of seen) {
    if (!times.some((time) => time > now - windowMs)) seen.delete(key);
  }
}

// forgets everything (tests call it, so one test's requests don't count against the next one)
export function forgetLimits() {
  seen.clear();
}
