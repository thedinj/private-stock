import { describe, expect, it } from "vitest";

import {
    calendarLevels,
    calendarYear,
    cornerOf,
    levelOf,
    median,
    squarify,
    waffleCells,
} from "./insightCharts";

describe("squarify", () => {
    it("fills the box exactly, each tile its share of the area", () => {
        const rects = squarify([6, 6, 4, 3, 2, 2, 1], 600, 400);
        const area = rects.reduce((sum, rect) => sum + rect.w * rect.h, 0);

        expect(area).toBeCloseTo(600 * 400);
        expect((rects[0]?.w ?? 0) * (rects[0]?.h ?? 0)).toBeCloseTo((600 * 400 * 6) / 24);

        for (const rect of rects) {
            expect(rect.x + rect.w).toBeLessThanOrEqual(600 + 1e-6);
            expect(rect.y + rect.h).toBeLessThanOrEqual(400 + 1e-6);
        }
    });

    it("draws nothing for nothing", () => {
        expect(squarify([0, 0], 100, 100)).toEqual([
            { x: 0, y: 0, w: 0, h: 0 },
            { x: 0, y: 0, w: 0, h: 0 },
        ]);
    });
});

describe("waffleCells", () => {
    it("shares out exactly a hundred cells by largest remainder", () => {
        const cells = waffleCells([
            { key: "a", value: 1 },
            { key: "b", value: 1 },
            { key: "c", value: 1 },
        ]);

        expect(cells).toHaveLength(100);
        expect(cells.filter((key) => key === "a")).toHaveLength(34);
        expect(cells.filter((key) => key === "c")).toHaveLength(33);
    });

    it("gives no cell to a sliver, and none at all to an empty room", () => {
        const cells = waffleCells([
            { key: "big", value: 1000 },
            { key: "sliver", value: 1 },
        ]);

        expect(cells.every((key) => key === "big")).toBe(true);
        expect(waffleCells([{ key: "a", value: 0 }])).toEqual([]);
    });
});

describe("the quadrant", () => {
    it("splits by the middle count and the person's own share", () => {
        const split = { videos: median([2, 4, 6, 8]), share: 0.25 };

        expect(split.videos).toBe(5);
        expect(cornerOf(8, 0.5, split)).toBe("core");
        expect(cornerOf(8, 0.1, split)).toBe("overstock");
        expect(cornerOf(2, 0.5, split)).toBe("gems");
        expect(cornerOf(2, 0.1, split)).toBe("shrug");
    });
});

describe("calendarYear", () => {
    it("lays every day of the year out by Monday-first weeks", () => {
        const days = calendarYear(2026, new Map([["2026-01-05", 3]]));

        expect(days).toHaveLength(365);
        // 1 January 2026 is a Thursday.
        expect(days[0]).toEqual({ day: "2026-01-01", week: 0, weekday: 3, count: 0 });
        expect(days[4]).toEqual({ day: "2026-01-05", week: 1, weekday: 0, count: 3 });
        expect(calendarYear(2024, new Map())).toHaveLength(366);
    });

    it("shades a day by the quartile it reaches, and none for none", () => {
        const thresholds = calendarLevels([0, 1, 2, 3, 4, 5, 6, 7, 8]);

        expect([0, 1, 4, 8].map((count) => levelOf(count, thresholds))).toEqual([0, 1, 2, 4]);
    });
});
