import { describe, expect, it } from "vitest";
import { nextTrackerSync, trackerSyncSchedule } from "./tracker-schedule.js";

describe("nextTrackerSync", () => {
  it("returns the coming Monday 09:15 local time", () => {
    const now = new Date(2026, 11, 16, 18, 0); // Wed 16 Dec 2026
    const next = nextTrackerSync(now);
    expect(next.getDay()).toBe(1);
    expect(next.getDate()).toBe(21);
    expect(next.getHours()).toBe(9);
    expect(next.getMinutes()).toBe(15);
  });

  it("returns today when it is Monday before 09:15", () => {
    const next = nextTrackerSync(new Date(2026, 11, 21, 8, 0));
    expect(next.getDate()).toBe(21);
  });

  it("skips to next week once Monday 09:15 has passed", () => {
    const next = nextTrackerSync(new Date(2026, 11, 21, 9, 15));
    expect(next.getDate()).toBe(28);
  });

  it("previous run is one week before the next", () => {
    const s = trackerSyncSchedule(new Date(2026, 11, 16, 18, 0));
    expect(new Date(s.nextSyncAt).getTime() - new Date(s.previousSyncAt).getTime()).toBeGreaterThan(6.9 * 864e5);
  });
});
