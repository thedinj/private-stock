import { describe, expect, it } from "vitest";

import { deadlineAfter } from "./schedule.js";

describe("the deadline", () => {
    it("is the same morning for a start in the small hours", () => {
        const start = new Date(2026, 11, 13, 2, 5);

        expect(deadlineAfter(start, "05:00")).toEqual(new Date(2026, 11, 13, 5, 0));
    });

    it("is tomorrow morning for a start after it, rather than no time at all", () => {
        const start = new Date(2026, 11, 13, 6, 0);

        expect(deadlineAfter(start, "05:00")).toEqual(new Date(2026, 11, 14, 5, 0));
    });

    it("rolls over the end of a month", () => {
        expect(deadlineAfter(new Date(2026, 11, 31, 23, 0), "05:00")).toEqual(
            new Date(2027, 0, 1, 5, 0)
        );
    });
});
