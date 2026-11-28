import { describe, expect, it } from "vitest";

import { activeWindowMs, resumesAt } from "./activity.js";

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
