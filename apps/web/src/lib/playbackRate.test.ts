import { describe, expect, it } from "vitest";

import { ALTERNATE_SPEEDS, DEFAULT_ALTERNATE_SPEED, snapAlternateSpeed } from "./playbackRate";

describe("snapAlternateSpeed", () => {
    it("is never 1×, or the speed button's press would do nothing", () => {
        expect(ALTERNATE_SPEEDS).not.toContain(1);
        expect(snapAlternateSpeed("1")).not.toBe(1);
    });

    it("keeps every offered speed", () => {
        for (const rate of ALTERNATE_SPEEDS) {
            expect(snapAlternateSpeed(String(rate))).toBe(rate);
        }
    });

    it("falls back to half for nothing stored or something unreadable", () => {
        expect(snapAlternateSpeed(null)).toBe(DEFAULT_ALTERNATE_SPEED);
        expect(snapAlternateSpeed("fast")).toBe(DEFAULT_ALTERNATE_SPEED);
        expect(DEFAULT_ALTERNATE_SPEED).toBe(0.5);
    });
});
