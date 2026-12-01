import { describe, expect, it } from "vitest";

import {
    INSIGHT_BARELY_MIN_ITEMS,
    INSIGHT_BELOVED_MIN,
    INSIGHT_HOT_MIN,
    INSIGHT_RISING_OUTSIDE,
    INSIGHT_COLD_DAYS,
    INSIGHT_FEW_ITEMS,
    INSIGHT_LIST_KEEP,
    INSIGHT_MIN_RATED,
    INSIGHT_PAIR_MIN_ITEMS,
    pairInsights,
    smoothedRating,
    tagInsightLists,
} from "./insights.js";
import type { InsightTagStat } from "./schemas/insights.js";

const NOW = new Date("2026-11-30T12:00:00Z");

const stat = (tagId: string, patch: Partial<InsightTagStat> = {}): InsightTagStat => ({
    tagId,
    name: tagId,
    favorite: false,
    videos: 10,
    rated: 0,
    ratingSum: 0,
    unwatched: 0,
    rated5: 0,
    rated4: 0,
    hearted: 0,
    clips: 0,
    captures: 0,
    listed: 0,
    recentWatched: 0,
    recentClips: 0,
    recentCaptures: 0,
    recentListed: 0,
    lastViewedAt: "2026-11-29 12:00:00",
    mentions: 0,
    ...patch,
});

/** `rated` items all rated `stars`. */
const rated = (tagId: string, count: number, stars: number, patch: Partial<InsightTagStat> = {}) =>
    stat(tagId, { rated: count, ratingSum: count * stars, ...patch });

const ids = (entries: { tagId: string }[]): string[] => entries.map((entry) => entry.tagId);

describe("smoothedRating", () => {
    it("says nothing below the minimum number of ratings", () => {
        expect(smoothedRating(rated("a", INSIGHT_MIN_RATED - 1, 5), 3)).toBeNull();
        expect(smoothedRating(rated("a", INSIGHT_MIN_RATED, 5), 3)).not.toBeNull();
    });

    it("pulls a short record toward the person's own average", () => {
        const few = smoothedRating(rated("a", 3, 5), 3) ?? 0;
        const many = smoothedRating(rated("b", 30, 5), 3) ?? 0;

        expect(few).toBeLessThan(many);
        expect(many).toBeLessThan(5);
    });
});

describe("tagInsightLists", () => {
    it("finds tags rated highly that are not favourites, best first", () => {
        const lists = tagInsightLists(
            [
                rated("loved", 20, 5),
                rated("liked", 6, 5),
                rated("hearted", 20, 5, { favorite: true }),
                rated("meh", 20, 3),
                rated("one-hit", 1, 5),
            ],
            3,
            NOW
        );

        expect(ids(lists.ratedNotFavorite)).toEqual(["loved", "liked"]);
        expect(lists.ratedNotFavorite[0]?.average).toBe(5);
    });

    it("has no rating lists for somebody who rated nothing", () => {
        const lists = tagInsightLists([rated("a", 20, 5), rated("b", 20, 1)], null, NOW);

        expect(lists.ratedNotFavorite).toEqual([]);
        expect(lists.lowRated).toEqual([]);
    });

    it("finds consistently low-rated tags, worst first", () => {
        const lists = tagInsightLists(
            [rated("bad", 10, 1), rated("poor", 10, 2), rated("fine", 10, 4)],
            3,
            NOW
        );

        expect(ids(lists.lowRated)).toEqual(["bad"]);
    });

    it("finds favourites in short supply, fewest first", () => {
        const lists = tagInsightLists(
            [
                stat("two", { favorite: true, videos: 2 }),
                stat("edge", { favorite: true, videos: INSIGHT_FEW_ITEMS }),
                stat("plenty", { favorite: true, videos: INSIGHT_FEW_ITEMS + 1 }),
                stat("not-fav", { videos: 1 }),
            ],
            null,
            NOW
        );

        expect(ids(lists.favoritesFew)).toEqual(["two", "edge"]);
    });

    it("finds favourites gone cold, never-watched and longest-unwatched first", () => {
        const longAgo = new Date(NOW.getTime() - (INSIGHT_COLD_DAYS + 10) * 86_400_000);
        const sqlite = longAgo.toISOString().slice(0, 19).replace("T", " ");
        const lists = tagInsightLists(
            [
                stat("cold", { favorite: true, lastViewedAt: sqlite }),
                stat("never", { favorite: true, lastViewedAt: null }),
                stat("warm", { favorite: true }),
                stat("cold-not-fav", { lastViewedAt: null }),
            ],
            null,
            NOW
        );

        expect(ids(lists.favoritesCold)).toEqual(["never", "cold"]);
    });

    it("finds favourites with unwatched items, most first", () => {
        const lists = tagInsightLists(
            [
                stat("some", { favorite: true, unwatched: 2 }),
                stat("lots", { favorite: true, unwatched: 9 }),
                stat("none", { favorite: true, unwatched: 0 }),
            ],
            null,
            NOW
        );

        expect(ids(lists.favoritesUnwatched)).toEqual(["lots", "some"]);
    });

    it("ranks the barely rated", () => {
        const lists = tagInsightLists(
            [
                stat("sparse", { videos: INSIGHT_BARELY_MIN_ITEMS + 10, rated: 1 }),
                stat("rated", { videos: INSIGHT_BARELY_MIN_ITEMS, rated: 9 }),
            ],
            null,
            NOW
        );

        expect(ids(lists.barelyRated)).toEqual(["sparse"]);
    });

    it("ranks the most beloved by what was done for them, not by volume", () => {
        const lists = tagInsightLists(
            [
                // Two hundred middling videos score nothing: only 4-5★ count.
                stat("prolific", { videos: 200, rated: 200, ratingSum: 600 }),
                stat("adored", { rated5: 4, clips: 3 }),
                stat("liked", { rated4: 2, hearted: 2 }),
                stat("stray", { clips: 1 }),
            ],
            null,
            NOW
        );

        expect(ids(lists.beloved)).toEqual(["adored", "liked"]);
        expect(lists.beloved[0]?.beloved).toBe(4 * 3 + 3 * 2);
        expect(INSIGHT_BELOVED_MIN).toBeGreaterThan(2);
    });

    it("does not score a heart on the performer", () => {
        const lists = tagInsightLists([stat("hearted", { favorite: true })], null, NOW);

        expect(lists.beloved).toEqual([]);
    });

    it("ranks who is hot from the last month, and marks the newcomers", () => {
        const old = Array.from({ length: INSIGHT_RISING_OUTSIDE }, (_, index) =>
            stat(`old${String(index).padStart(2, "0")}`, { rated5: 10, recentWatched: 3 })
        );
        const lists = tagInsightLists(
            [
                ...old,
                stat("newcomer", { rated4: 5, recentClips: 2 }),
                stat("quiet", { rated5: 10 }),
                stat("glance", { recentWatched: INSIGHT_HOT_MIN - 1 }),
            ],
            null,
            NOW
        );

        expect(lists.hot[0]?.tagId).toBe("newcomer");
        expect(lists.hot[0]?.rising).toBe(true);
        expect(lists.hot.slice(1).every((entry) => !entry.rising)).toBe(true);
        expect(ids(lists.hot)).not.toContain("quiet");
        expect(ids(lists.hot)).not.toContain("glance");
    });

    it("does not call a favourite with no items cold", () => {
        const lists = tagInsightLists(
            [stat("empty", { favorite: true, videos: 0, lastViewedAt: null })],
            null,
            NOW
        );

        expect(lists.favoritesCold).toEqual([]);
        expect(ids(lists.favoritesFew)).toEqual(["empty"]);
    });

    it("keeps a bounded number per list", () => {
        const many = Array.from({ length: INSIGHT_LIST_KEEP + 5 }, (_, index) =>
            stat(`t${index}`, { favorite: true, unwatched: 1 })
        );

        expect(tagInsightLists(many, null, NOW).favoritesUnwatched).toHaveLength(INSIGHT_LIST_KEEP);
    });
});

describe("pairInsights", () => {
    const names = new Map([
        ["a", "A"],
        ["b", "B"],
        ["c", "C"],
    ]);

    it("keeps pairs rated highly together over enough shared items", () => {
        const pairs = pairInsights(
            [
                { a: "a", b: "b", videos: 10, rated: 10, ratingSum: 50 },
                { a: "a", b: "c", videos: 10, rated: 10, ratingSum: 20 },
                { a: "b", b: "c", videos: INSIGHT_PAIR_MIN_ITEMS - 1, rated: 2, ratingSum: 10 },
            ],
            names,
            3
        );

        expect(pairs).toEqual([
            {
                a: { tagId: "a", name: "A" },
                b: { tagId: "b", name: "B" },
                videos: 10,
                rated: 10,
                average: 5,
            },
        ]);
    });

    it("has none for somebody who rated nothing", () => {
        expect(
            pairInsights([{ a: "a", b: "b", videos: 10, rated: 10, ratingSum: 50 }], names, null)
        ).toEqual([]);
    });
});
