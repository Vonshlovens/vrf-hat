// Lets the every-minute cron skip Postgres while no draw can be due, so Neon's
// compute can scale to zero between draws. cloudflare/worker.js keeps the time
// of the next check in Workers KV; the app deletes it whenever a change could
// bring that time forward (src/lib/server/raffles.ts, `wakeCron`), so the next
// cron run checks Postgres and works the time out again. Plain JS: the Worker
// entry imports it outside the SvelteKit build.

/** The KV key holding the next check, in epoch milliseconds. */
export const WAKE_KEY = "cron:wake-at";

/** The longest the cron goes without checking, in case a change didn't clear the key. */
export const MAX_SLEEP_MS = 6 * 60 * 60 * 1000;

/**
 * Whether a cron run at `now` should check Postgres. A missing or unreadable
 * time means it doesn't know, so it checks.
 * @param {string | null} stored
 * @param {number} now
 */
export function cronIsDue(stored, now) {
  const wakeAt = Number(stored);
  return stored === null || !Number.isFinite(wakeAt) || wakeAt <= now;
}

/**
 * When to check next, as stored in KV.
 * @param {number | null} wakeAt from `runDue`: 0 while a draw waits on Chainlink, the earliest scheduled draw, or null for none
 * @param {number} now
 */
export function nextWake(wakeAt, now) {
  return String(Math.min(wakeAt ?? Infinity, now + MAX_SLEEP_MS));
}
