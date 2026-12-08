import { describe, expect, it } from "vitest";

import { packWide, pictureAspect, shelfTiles, snapArrangement, wideLayout } from "./arrangement";

const UP = 9 / 16;
const WIDE = 16 / 9;

const spans = (aspects: number[], columns: number) =>
    packWide(aspects, columns).map((slot) => slot.span);

describe("snapArrangement", () => {
    it("keeps a known arrangement and defaults the rest", () => {
        expect(snapArrangement("wall")).toBe("wall");
        expect(snapArrangement(null)).toBe("wide");
        expect(snapArrangement("tall")).toBe("wide");
    });
});

describe("pictureAspect", () => {
    it("is 16:9 until the size is known", () => {
        expect(pictureAspect({ width: null, height: null })).toBe(16 / 9);
        expect(pictureAspect(null)).toBe(16 / 9);
        expect(pictureAspect({ width: 1080, height: 1920 })).toBe(9 / 16);
    });
});

describe("packWide", () => {
    it("gives an upright or square picture one column and a landscape one two", () => {
        expect(spans([UP, WIDE, 1], 4)).toEqual([1, 2, 1]);
    });

    it("widens the row's last landscape tile to finish it", () => {
        expect(packWide([WIDE, UP, UP, WIDE, WIDE], 5)).toEqual([
            { span: 3, whole: false },
            { span: 1, whole: false },
            { span: 1, whole: false },
            { span: 2, whole: false },
            { span: 2, whole: false },
        ]);
    });

    it("widens an upright one, shown whole, when the row has nothing else", () => {
        expect(packWide([UP, WIDE, UP, UP], 2)).toEqual([
            { span: 2, whole: true },
            { span: 2, whole: false },
            { span: 1, whole: false },
            { span: 1, whole: false },
        ]);
    });

    it("leaves the last row short", () => {
        expect(spans([WIDE, WIDE, UP], 4)).toEqual([2, 2, 1]);
    });

    it("fills every row but the last, whatever the mix", () => {
        const aspects = Array.from({ length: 60 }, (_, i) => ((i * 7) % 5 < 2 ? UP : WIDE));

        for (let columns = 2; columns <= 9; columns++) {
            let used = 0;

            for (const span of spans(aspects, columns)) {
                used += span;
                // Over means a row was left short and the next tile was counted into it.
                expect(used).toBeLessThanOrEqual(columns);
                if (used === columns) used = 0;
            }
        }
    });
});

describe("wideLayout", () => {
    it("is never fewer than two columns, however narrow or large", () => {
        expect(wideLayout(388, 5, true).columns).toBe(2);
        expect(wideLayout(0, 2, false).columns).toBe(2);
    });

    it("makes two columns close to 16:9", () => {
        const layout = wideLayout(1200, 2, false);

        expect(layout.aspectOf(1)).toBeCloseTo(3 / 4);
        expect(layout.aspectOf(2)).toBeGreaterThan(1.5);
        expect(layout.aspectOf(2)).toBeLessThan(1.7);
    });
});

describe("shelfTiles", () => {
    const mix = Array.from({ length: 24 }, (_, i) => (i % 3 === 0 ? WIDE : UP));

    it("fills whole rows near one height, two or three on a phone", () => {
        for (const [width, rows] of [
            [388, 3],
            [740, 2],
            [1100, 2],
        ]) {
            for (const pictures of [mix, mix.map(() => WIDE), mix.map(() => UP)]) {
                const tiles = shelfTiles(pictures, width);
                let used = 0;
                let count = 0;

                for (const tile of tiles) {
                    used += tile.width + (used > 0 ? 12 : 0);
                    expect(used).toBeLessThanOrEqual(width + 0.01);
                    expect(tile.height).toBeGreaterThan(95);
                    expect(tile.height).toBeLessThan(250);

                    if (used > width - 0.01) {
                        count++;
                        used = 0;
                    }
                }

                expect(count).toBe(rows);
                expect(used).toBe(0);
            }
        }
    });

    it("does not stretch a short shelf", () => {
        expect(shelfTiles([WIDE, UP], 1100).map((tile) => tile.height)).toEqual([160, 160]);
        expect(shelfTiles([], 1100)).toEqual([]);
    });
});
