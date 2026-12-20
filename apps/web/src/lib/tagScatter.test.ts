import { describe, expect, it } from "vitest";

import { nudge, videosAxis } from "./tagScatter";

describe("videosAxis", () => {
    it("runs from nothing to the most, on a log scale", () => {
        const axis = videosAxis([9, 99]);

        expect(axis.at(0)).toBe(0);
        expect(axis.at(99)).toBe(1);
        expect(axis.at(9)).toBeCloseTo(0.5);
        expect(axis.ticks).toEqual([1, 10]);
    });

    it("widens to atLeast so a small set keeps its proportions", () => {
        const axis = videosAxis([3], { atLeast: 99 });

        expect(axis.at(9)).toBeCloseTo(0.5);
        expect(axis.ticks).toEqual([1, 10]);
    });

    it("starts at from, leaving no empty band on the left", () => {
        const axis = videosAxis([5, 500], { from: 5 });

        expect(axis.at(5)).toBe(0);
        expect(axis.at(500)).toBe(1);
        expect(axis.ticks).toEqual([10, 100]);
    });

    it("puts a lone figure in the middle", () => {
        expect(videosAxis([7], { from: 7 }).at(7)).toBe(0.5);
    });
});

describe("nudge", () => {
    it("is the same for the same id and small", () => {
        const [dx, dy] = nudge("abc");

        expect(nudge("abc")).toEqual([dx, dy]);
        expect(Math.abs(dx)).toBeLessThanOrEqual(5);
        expect(Math.abs(dy)).toBeLessThanOrEqual(4);
    });
});
