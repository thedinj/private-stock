import { describe, expect, it } from "vitest";

import { RUN_ANYWAY_MS, activeWindowMs, holdsUntil, resumesAt, runningAnyway } from "./activity.js";

describe("resumesAt", () => {
    const now = 1_000_000_000;

    it("holds work for the window after the last sign of somebody", () => {
        expect(resumesAt(now - 1_000, now)).toBe(now - 1_000 + activeWindowMs());
    });

    it("lets work run once the window has passed, or when nobody has ever been", () => {
        expect(resumesAt(now - activeWindowMs(), now)).toBeNull();
        expect(resumesAt(null, now)).toBeNull();
    });
});

describe("holdsUntil", () => {
    const now = 1_000_000_000;
    const later = new Date(now + RUN_ANYWAY_MS).toISOString();
    const earlier = new Date(now - 1).toISOString();

    it("lets work run while somebody is here, for as long as an admin said to", () => {
        expect(runningAnyway(later, now)).toBe(true);
        expect(holdsUntil(now - 1_000, later, now)).toBeNull();
    });

    it("holds again once the hour is up, and ignores a value that is not a time", () => {
        expect(runningAnyway(earlier, now)).toBe(false);
        expect(runningAnyway("not a time", now)).toBe(false);
        expect(holdsUntil(now - 1_000, earlier, now)).toBe(now - 1_000 + activeWindowMs());
        expect(holdsUntil(now - 1_000, null, now)).toBe(now - 1_000 + activeWindowMs());
    });
});
