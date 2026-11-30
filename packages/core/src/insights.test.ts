import { describe, expect, it } from "vitest";

import {
    INSIGHT_COLD_DAYS,
    INSIGHT_FEW_ITEMS,
    INSIGHT_LIST_KEEP,
    INSIGHT_MIN_RATED,
    smoothedRating,
    tagInsightLists,
} from "./insights.js";
import type { InsightTagStat } from "./schemas/insights.js";

const NOW = new Date("2026-11-30T12:00:00Z");

const stat = (tagId: string, patch: Partial<InsightTagStat> = {}): InsightTagStat => ({
    tagId,
    name: tagId,
    favorite: false,
    items: 10,
    rated: 0,
    ratingSum: 0,
    unwatched: 0,
    lastViewedAt: "2026-11-29 12:00:00",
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
                stat("two", { favorite: true, items: 2 }),
                stat("edge", { favorite: true, items: INSIGHT_FEW_ITEMS }),
                stat("plenty", { favorite: true, items: INSIGHT_FEW_ITEMS + 1 }),
                stat("not-fav", { items: 1 }),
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

    it("keeps a bounded number per list", () => {
        const many = Array.from({ length: INSIGHT_LIST_KEEP + 5 }, (_, index) =>
            stat(`t${index}`, { favorite: true, unwatched: 1 })
        );

        expect(tagInsightLists(many, null, NOW).favoritesUnwatched).toHaveLength(INSIGHT_LIST_KEEP);
    });
});
