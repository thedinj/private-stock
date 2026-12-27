import { describe, expect, it } from "vitest";

import { PathSafetyError } from "./errors.js";
import { seeded } from "./tagPicture.js";
import { PRINT_POOL, planPrintPool, printFrameRelPath, type PoolFace } from "./tagPrints.js";

/** Which faces of a performer are read ahead for their page (§6 "Prints are read ahead"). */

const DAY = 24 * 60 * 60 * 1000;
const NOW = 20_000 * DAY;
const face = (mediaId: string, more: Partial<PoolFace> = {}): PoolFace => ({
    mediaId,
    atMs: 10_000,
    durationMs: 600_000,
    loved: false,
    readyAt: null,
    ...more,
});
const many = (count: number, more: Partial<PoolFace> = {}) =>
    Array.from({ length: count }, (_, i) => face(`${more.loved ? "loved" : "item"}-${i}`, more));
const plan = (faces: PoolFace[], now = NOW) => planPrintPool("tag", faces, now, seeded(1));

describe("a performer's pool", () => {
    it("fills with different items, half of them loved", () => {
        const { add, drop } = plan([...many(20), ...many(20, { loved: true })]);

        expect(new Set(add.map((each) => each.mediaId)).size).toBe(PRINT_POOL);
        expect(add.filter((each) => each.loved)).toHaveLength(PRINT_POOL / 2);
        expect(drop).toEqual([]);
    });

    it("takes further moments of a video only when items run out, and well apart", () => {
        const { add } = plan([
            face("a", { atMs: 10_000 }),
            face("a", { atMs: 12_000 }),
            face("a", { atMs: 200_000 }),
            face("b"),
        ]);

        expect(add).toHaveLength(3);
        expect(new Set(add.slice(0, 2).map((each) => each.mediaId)).size).toBe(2);
    });

    it("reads nothing twice, and tops up only what is missing", () => {
        const ready = many(4, { readyAt: NOW - 30 * DAY });

        expect(plan([...ready, face("new-1"), face("new-2"), face("new-3")]).add).toHaveLength(2);
        expect(plan(ready)).toEqual({ add: [], drop: [] });
    });

    it("swaps its oldest face on one day in seven, once", () => {
        const full = many(PRINT_POOL).map((each, i) => ({
            ...each,
            readyAt: NOW - (30 + i) * DAY,
        }));
        const days = Array.from({ length: 7 }, (_, i) => NOW + i * DAY);
        const swaps = days.map((day) => plan([...full, face("new")], day));
        const swapped = swaps.findIndex(({ add }) => add.length > 0);

        expect(swaps.filter(({ add }) => add.length > 0)).toHaveLength(1);
        expect(swaps[swapped]).toMatchObject({
            add: [{ mediaId: "new" }],
            drop: [{ mediaId: `item-${PRINT_POOL - 1}` }],
        });

        const after = [
            ...full.slice(0, -1),
            face("new", { readyAt: days[swapped]! }),
            face("newer"),
        ];

        expect(plan(after, days[swapped]! + 1_000).add).toEqual([]);
        // Nothing to put in its place: it stays.
        expect(days.every((day) => plan(full, day).drop.length === 0)).toBe(true);
    });
});

describe("a frame's path", () => {
    it("is built only from an item's id and a moment", () => {
        expect(printFrameRelPath("abcdef-123", "clip", 5)).toBe("prints/ab/abcdef-123-clip-5.webp");
        expect(() => printFrameRelPath("../../etc/x", "face", 5)).toThrow(PathSafetyError);
        expect(() => printFrameRelPath("abcdef-123", "face", 1.5)).toThrow(PathSafetyError);
    });
});
