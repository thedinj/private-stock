import { describe, expect, it, vi } from "vitest";

import type { InventoryGroupRow } from "@private-stock/db";

/**
 * The inventory from the grouped pass (§14i): every breakdown is a sum over the same rows, read a
 * library at a time. The statement itself is tested in `packages/db`.
 */

vi.mock("@private-stock/db", () => ({}));

const { inventoryOf } = await import("./insights.js");

const group = (patch: Partial<InventoryGroupRow>): InventoryGroupRow => ({
    kind: "video",
    rootId: "r1",
    codec: "h264",
    orientation: "landscape",
    resolution: "1080",
    items: 1,
    durationMs: 0,
    bytes: 0,
    rating1: 0,
    rating2: 0,
    rating3: 0,
    rating4: 0,
    rating5: 0,
    watched: 0,
    withPerformer: 0,
    watchedOftenUnrated: 0,
    neverOpened: 0,
    cullItems: 0,
    cullBytes: 0,
    ...patch,
});

describe("inventoryOf", () => {
    it("sums every breakdown over the groups", () => {
        const inventory = inventoryOf(
            [
                group({ items: 3, durationMs: 300, bytes: 30, rating5: 2, watched: 1 }),
                group({ items: 2, codec: "hevc", resolution: "2160", durationMs: 200, rating1: 1 }),
                group({
                    kind: "image",
                    rootId: "r2",
                    codec: null,
                    orientation: "portrait",
                    items: 4,
                    bytes: 40,
                    withPerformer: 2,
                }),
            ],
            new Map([
                ["r1", "Videos"],
                ["r2", "Photos"],
            ]),
            [
                { key: "2026-11", count: 2 },
                { key: "2026-10", count: 1 },
                { key: "2026-11", count: 3 },
            ],
            { clips: 5, captures: 6 }
        );

        expect(inventory).toMatchObject({
            videos: 5,
            images: 4,
            clips: 5,
            captures: 6,
            videoDurationMs: 500,
            bytes: 70,
            ratings: [1, 0, 0, 0, 2],
            coverage: { rated: 3, watched: 1, withPerformer: 2 },
        });
        expect(inventory.libraries).toEqual([
            { rootId: "r1", label: "Videos", items: 5, bytes: 30 },
            { rootId: "r2", label: "Photos", items: 4, bytes: 40 },
        ]);
        expect(inventory.codecs).toEqual([
            { key: "h264", count: 3 },
            { key: "hevc", count: 2 },
        ]);
        expect(inventory.resolutions).toEqual([
            { key: "1080", count: 3 },
            { key: "2160", count: 2 },
        ]);
        expect(inventory.orientations).toEqual([
            { key: "landscape", count: 5 },
            { key: "portrait", count: 4 },
        ]);
        expect(inventory.addedByMonth).toEqual([
            { key: "2026-10", count: 1 },
            { key: "2026-11", count: 5 },
        ]);
    });
});
