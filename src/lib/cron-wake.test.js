import { describe, expect, it } from "vite-plus/test";
import { cronIsDue, MAX_SLEEP_MS, nextWake } from "./cron-wake.js";

const now = Date.UTC(2026, 10, 23, 12, 0);

describe("cron wake time", () => {
  it("checks Postgres when the time is missing, unreadable or reached", () => {
    expect(cronIsDue(null, now)).toBe(true);
    expect(cronIsDue("soon", now)).toBe(true);
    expect(cronIsDue(String(now), now)).toBe(true);
    expect(cronIsDue("0", now)).toBe(true);
    expect(cronIsDue(String(now + 1), now)).toBe(false);
  });

  it("wakes for the next draw, but never sleeps past the cap", () => {
    expect(nextWake(0, now)).toBe("0");
    expect(nextWake(now + 60_000, now)).toBe(String(now + 60_000));
    expect(nextWake(null, now)).toBe(String(now + MAX_SLEEP_MS));
    expect(nextWake(now + 2 * MAX_SLEEP_MS, now)).toBe(String(now + MAX_SLEEP_MS));
  });
});
