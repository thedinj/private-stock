import { describe, expect, it, vi } from "vitest";

import type { InventoryGroupRow } from "@private-stock/db";

/**
 * The inventory from the grouped pass (§14i): every breakdown is a sum over the same rows, read a
 * library at a time. The statement itself is tested in `packages/db`.
 */

vi.mock("@private-stock/db", () => ({}));

const { inventoryOf, mergeTop, sumTagStats } = await import("./insights.js");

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
    withKeyword: 0,
    keywordRating1: 0,
    keywordRating2: 0,
    keywordRating3: 0,
    keywordRating4: 0,
    keywordRating5: 0,
    namedOnly: 0,
    hearted: 0,
    clipped: 0,
    watchedOftenUnrated: 0,
    neverOpened: 0,
    lovedUnseen: 0,
    unwatched: 0,
    unwatchedBytes: 0,
    cullItems: 0,
    cullBytes: 0,
    midBytes: 0,
    highBytes: 0,
    unratedBytes: 0,
    ...patch,
});

describe("inventoryOf", () => {
    it("sums every breakdown over the groups", () => {
        const inventory = inventoryOf(
            [
                group({
                    items: 3,
                    durationMs: 300,
                    bytes: 30,
                    rating5: 2,
                    watched: 1,
                    withPerformer: 2,
                    withKeyword: 1,
                    keywordRating5: 1,
                    hearted: 1,
                    clipped: 1,
                    highBytes: 20,
                    unratedBytes: 10,
                }),
                group({
                    items: 2,
                    codec: "hevc",
                    resolution: "2160",
                    durationMs: 200,
                    rating1: 1,
                    namedOnly: 1,
                }),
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
            {
                savedByMonth: [
                    { key: "2026-11", count: 2 },
                    { key: "2026-10", count: 1 },
                    { key: "2026-11", count: 3 },
                ],
                savedByDay: [
                    { key: "2026-11-02", count: 1 },
                    { key: "2026-11-01", count: 2 },
                    { key: "2026-11-02", count: 1 },
                ],
                recordedByYear: [
                    { key: "2024", count: 2 },
                    { key: "2021", count: 1 },
                    { key: "2024", count: 1 },
                ],
                nameOrigins: [
                    { key: "hand", count: 1 },
                    { key: "face", count: 1 },
                    { key: "faceConfirmed", count: 2 },
                    { key: "onScreenConfirmed", count: 1 },
                    { key: "filenameConfirmed", count: 4 },
                ],
            },
            { clips: 5, captures: 6 },
            12
        );

        expect(inventory).toMatchObject({
            videos: 5,
            images: 4,
            clips: 5,
            captures: 6,
            videoDurationMs: 500,
            bytes: 70,
            ratings: [1, 0, 0, 0, 2],
            keywordRatings: [0, 0, 0, 0, 1],
            // A photo's performer is not counted: organising figures are the videos'.
            coverage: {
                rated: 3,
                watched: 1,
                withPerformer: 2,
                withKeyword: 1,
                hearted: 1,
                clipped: 1,
            },
            // A confirmed suggestion counts for what suggested it, and is said apart.
            nameOrigins: {
                hand: 1,
                face: 3,
                onScreen: 1,
                filename: 4,
                namedOnly: 1,
                faceConfirmed: 2,
                onScreenConfirmed: 1,
                filenameConfirmed: 4,
            },
            diskByRating: { low: 0, lowInPile: 12, mid: 0, high: 20, unrated: 10, photos: 40 },
        });
        expect(inventory.libraries).toEqual([
            {
                rootId: "r1",
                label: "Videos",
                items: 5,
                bytes: 30,
                videos: 5,
                withPerformer: 2,
                namedOnly: 1,
            },
            {
                rootId: "r2",
                label: "Photos",
                items: 4,
                bytes: 40,
                videos: 0,
                withPerformer: 0,
                namedOnly: 0,
            },
        ]);
        expect(inventory.savedByDay).toEqual([
            { key: "2026-11-01", count: 2 },
            { key: "2026-11-02", count: 2 },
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
        expect(inventory.savedByMonth).toEqual([
            { key: "2026-10", count: 1 },
            { key: "2026-11", count: 5 },
        ]);
        expect(inventory.recordedByYear).toEqual([
            { key: "2021", count: 1 },
            { key: "2024", count: 3 },
        ]);
    });
});

describe("mergeTop", () => {
    it("takes the room's first few from each library's, in the list's order", () => {
        const parts = [
            [
                { mediaId: "a", key: 9 },
                { mediaId: "b", key: 2 },
            ],
            [{ mediaId: "c", key: 5 }],
        ];

        expect(mergeTop(parts, true)).toEqual(["a", "c", "b"]);
        expect(mergeTop(parts, false)).toEqual(["b", "c", "a"]);
    });
});

describe("sumTagStats", () => {
    const row = (tagId: string, videos: number) => ({
        tagId,
        name: tagId,
        favorite: false,
        videos,
        rated: 1,
        ratingSum: 4,
        ratedLow: 0,
        rated1: 0,
        rated2: 0,
        rated3: 1,
        unwatched: 0,
        rated5: 0,
        rated4: 1,
        hearted: 0,
        clips: 2,
        captures: 0,
        listed: 0,
        recentWatched: 1,
        recentClips: 0,
        recentCaptures: 0,
        recentListed: 0,
        recentRatedHigh: 0,
        recentHearted: 0,
        lastViewedAt: null,
    });

    it("sums a tag across libraries and adds tags only files name", () => {
        const stats = sumTagStats(
            [[row("jane", 2)], [row("jane", 3)]],
            new Map([["ghost", { name: "Ghost", favorite: true, n: 4 }]])
        );

        expect(
            stats.map((stat) => [
                stat.tagId,
                stat.videos,
                stat.rated4,
                stat.clips,
                stat.recentWatched,
                stat.mentions,
            ])
        ).toEqual([
            ["jane", 5, 2, 4, 2, 0],
            ["ghost", 0, 0, 0, 0, 4],
        ]);
    });
});
