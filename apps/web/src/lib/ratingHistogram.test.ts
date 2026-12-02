import { describe, expect, it } from "vitest";

import { histogramColumns } from "./ratingHistogram";

describe("histogramColumns", () => {
    it("scales the tallest column to the full height", () => {
        const columns = histogramColumns([0, 1, 2, 4, 2]);

        expect(columns.map((column) => column.height)).toEqual([0, 25, 50, 100, 50]);
        expect(columns.every((column) => column.ghost === null)).toBe(true);
    });

    it("draws the room's shape at the tag's size", () => {
        // The room rates evenly; the tag's 10 ratings are all 5★. The ghost is 2 per column.
        const columns = histogramColumns([0, 0, 0, 0, 10], [100, 100, 100, 100, 100]);

        expect(columns.map((column) => column.height)).toEqual([0, 0, 0, 0, 100]);
        expect(columns.map((column) => column.ghost)).toEqual([20, 20, 20, 20, 20]);
    });

    it("lets a ghost taller than every column set the scale", () => {
        // 4 ratings spread evenly against a room that gave nearly all 1★.
        const columns = histogramColumns([1, 1, 1, 1, 0], [96, 1, 1, 1, 1]);

        expect(columns[0]?.ghost).toBe(100);
        expect(columns[0]?.height).toBeCloseTo((1 / 3.84) * 100);
    });

    it("keeps one rating among many visible", () => {
        const columns = histogramColumns([1, 0, 0, 0, 500]);

        expect(columns[0]?.height).toBe(4);
        expect(columns[1]?.height).toBe(0);
    });

    it("draws no ghost for a tag nobody rated or an unrated room", () => {
        expect(histogramColumns([0, 0, 0, 0, 0], [1, 2, 3, 4, 5])[0]?.ghost).toBeNull();
        expect(histogramColumns([1, 0, 0, 0, 0], [0, 0, 0, 0, 0])[0]?.ghost).toBeNull();
    });
});
