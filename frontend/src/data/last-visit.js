// last-visit.js remembers when you last opened Opportunities, for "3 new matches
// since your last visit" at the top of it (plan item #23, see NewMatches in
// pages/Discovery.jsx).
//
// It's kept in this browser, under your account, like your other things here
// (accountKey in login-status.js keeps each account's apart):
//   localStorage    "scoutsearch-last-visit:<account>"   when your newest visit started
//   sessionStorage  "scoutsearch-visit-start:<account>"  the visit before that one, and when this
//                   tab worked it out, so reloading the page doesn't reset the count to 0. After
//                   6 hours it counts as a new visit, even in the same tab (a tab left open for
//                   days, or brought back when the browser restarts, would otherwise count from
//                   the same old visit all week)
// Logging out deletes both, along with the rest of your things on this browser
// (forgetAccountCopies in login-status.js), so on a shared computer the next
// person can't see when you were here. That means each device (and each
// login) starts over: the first visit shows nothing new, and the next one does.
// (It could be saved with your account instead, so it follows you between
// devices, but that needs a new column in the database.)
// One more thing it can't help: the time comes from this computer's clock, and
// a job's time from our database's. A clock a few minutes off moves the line
// by those few minutes.

// accountKey adds your account's id to a name
import { accountKey } from "../login-status.js";

// true if this text is a time (like "2026-11-22T15:04:05.000Z")
function isTime(text) {
  return typeof text === "string" && Number.isFinite(Date.parse(text));
}

// How long one visit lasts in a tab: 6 hours (in milliseconds)
const visitLength = 6 * 60 * 60 * 1000;

// When the visit before this one started (as text, like "2026-11-22T15:04:05.000Z"),
// or null if this is the first one on this browser (or nobody is logged in).
// The first time it runs in a tab, it also saves "now" as your newest visit.
// Every read and write is inside try/catch: storage can be turned off (some
// private windows). Then it's always a "first visit", and nothing new shows
export function previousVisit(account) {
  if (!account) return null;
  const tabKey = accountKey("scoutsearch-visit-start", account);
  const savedKey = accountKey("scoutsearch-last-visit", account);

  // This tab already worked it out in the last 6 hours (the page was reloaded):
  // the same answer as before. It's saved as { previous, at }: the visit before
  // this one (null on a first visit), and when this tab worked it out
  try {
    const thisTab = JSON.parse(sessionStorage.getItem(tabKey) ?? "null");
    const fresh = thisTab && typeof thisTab.at === "number" && Date.now() - thisTab.at >= 0 && Date.now() - thisTab.at < visitLength;
    if (fresh) return isTime(thisTab.previous) ? thisTab.previous : null;
  } catch {
    // storage is off, or the saved answer is broken: work it out again
  }

  // The newest visit saved on this browser, which is the one before this one now
  let previous = null;
  try {
    previous = localStorage.getItem(savedKey);
  } catch {
    // storage is off
  }
  if (!isTime(previous)) previous = null;

  // Remember it for this tab, and save this visit as the newest
  try {
    sessionStorage.setItem(tabKey, JSON.stringify({ previous: previous, at: Date.now() }));
    localStorage.setItem(savedKey, new Date().toISOString());
  } catch {
    // storage is off: nothing is remembered
  }
  return previous;
}
