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
    INSIGHT_HIT_MISS_MIN_RATED,
    INSIGHT_HIT_MISS_SHARE,
    INSIGHT_KEYWORD_MIN_RATED,
    INSIGHT_MAYBE_FAVORITE_MIN,
    INSIGHT_MAYBE_FAVORITE_SHARE,
    INSIGHT_PAIR_HIGH_MIN,
    INSIGHT_PAIR_MIN_ITEMS,
    INSIGHT_NETWORK_NODES,
    coStarNetwork,
    frequentPairs,
    keywordInsightLists,
    pairInsights,
    performerFigures,
    keptMean,
    keptShare,
    smoothedRating,
    starPerformers,
    tagInsightLists,
    tasteBand,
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
    ratedLow: 0,
    rated1: 0,
    rated2: 0,
    rated3: 0,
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
    recentRatedHigh: 0,
    recentHearted: 0,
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
    it("offers as maybe a favourite whoever has enough 4-5★ videos, and a fair share", () => {
        const top = INSIGHT_MAYBE_FAVORITE_MIN;
        const lists = tagInsightLists(
            [
                stat("many", { rated: 20, rated4: top + 2 }),
                stat("enough", { rated: top * 2, rated5: top }),
                stat("hearted", { rated: 20, rated5: 10, favorite: true }),
                stat("too-few", { rated: top, rated4: top - 1 }),
                // Enough good ones, but lost among the 3★ ones.
                stat("diluted", {
                    rated: Math.ceil(top / INSIGHT_MAYBE_FAVORITE_SHARE) + 1,
                    rated3: Math.ceil(top / INSIGHT_MAYBE_FAVORITE_SHARE) + 1 - top,
                    rated4: top,
                }),
            ],
            NOW
        );

        expect(ids(lists.ratedNotFavorite)).toEqual(["many", "enough"]);
    });

    it("finds hit and miss performers by two large camps, favourites left out", () => {
        const n = INSIGHT_HIT_MISS_MIN_RATED;
        const camp = Math.ceil(n * INSIGHT_HIT_MISS_SHARE);
        const lists = tagInsightLists(
            [
                stat("split", { rated: n, rated5: n / 2, ratedLow: n / 2 }),
                stat("edge", { rated: n, rated4: camp, ratedLow: camp }),
                stat("loved-with-duds", {
                    rated: n,
                    rated5: n / 2,
                    ratedLow: n / 2,
                    favorite: true,
                }),
                // A graded range: spread out, with no camp at the bottom.
                stat("graded", { rated: n, rated4: n / 2, ratedLow: camp - 1 }),
                stat("short", { rated: n - 1, rated5: 4, ratedLow: 4 }),
            ],
            NOW
        );

        expect(ids(lists.hitAndMiss)).toEqual(["split", "edge"]);
    });

    it("offers the same performers whether or not their Thin has been cleared out", () => {
        const top = INSIGHT_MAYBE_FAVORITE_MIN;
        const kept = { rated3: top, rated4: top };
        const before = tagInsightLists(
            [stat("judged", { ...kept, rated: top * 2 + 12, rated1: 6, rated2: 6, ratedLow: 12 })],
            NOW
        );
        const after = tagInsightLists([stat("judged", { ...kept, rated: top * 2 })], NOW);

        expect(ids(before.ratedNotFavorite)).toEqual(["judged"]);
        expect(ids(after.ratedNotFavorite)).toEqual(["judged"]);
    });

    it("finds favourites in short supply, fewest first", () => {
        const lists = tagInsightLists(
            [
                stat("two", { favorite: true, videos: 2 }),
                stat("edge", { favorite: true, videos: INSIGHT_FEW_ITEMS }),
                stat("plenty", { favorite: true, videos: INSIGHT_FEW_ITEMS + 1 }),
                stat("not-fav", { videos: 1 }),
            ],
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
            NOW
        );

        expect(ids(lists.beloved)).toEqual(["adored", "liked"]);
        expect(lists.beloved[0]?.beloved).toBe(4 * 3 + 3 * 2);
        expect(INSIGHT_BELOVED_MIN).toBeGreaterThan(2);
    });

    it("does not score a heart on the performer", () => {
        const lists = tagInsightLists([stat("hearted", { favorite: true })], NOW);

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
            NOW
        );

        expect(lists.favoritesCold).toEqual([]);
        expect(ids(lists.favoritesFew)).toEqual(["empty"]);
    });

    it("keeps a bounded number per list", () => {
        const many = Array.from({ length: INSIGHT_LIST_KEEP + 5 }, (_, index) =>
            stat(`t${index}`, { favorite: true, unwatched: 1 })
        );

        expect(tagInsightLists(many, NOW).favoritesUnwatched).toHaveLength(INSIGHT_LIST_KEEP);
    });
});

describe("pairInsights", () => {
    const names = new Map([
        ["a", "A"],
        ["b", "B"],
        ["c", "C"],
        ["d", "D"],
    ]);
    const pair = (
        a: string,
        b: string,
        videos: number,
        rated: number,
        high: number,
        kept = rated
    ) => ({
        a,
        b,
        videos,
        rated,
        ratingSum: high * 5 + (rated - high) * 2,
        kept,
        high,
    });

    it("keeps two stars together however rated, and anyone rated well together", () => {
        const pairs = pairInsights(
            [
                // Two stars, one shared video, rated badly: still worth seeing.
                pair("a", "b", 1, 1, 0),
                // Nobody's star, rated well together.
                pair("c", "d", 6, 4, INSIGHT_PAIR_HIGH_MIN),
                // Rated well, but under half of what was rated.
                pair("a", "c", 9, 8, INSIGHT_PAIR_HIGH_MIN),
                // One star only, and too few good videos.
                pair("a", "d", 5, 2, INSIGHT_PAIR_HIGH_MIN - 1),
            ],
            names,
            new Set(["a", "b"])
        );

        expect(pairs.map((p) => [p.a.name, p.b.name, p.high])).toEqual([
            ["C", "D", INSIGHT_PAIR_HIGH_MIN],
            ["A", "B", 0],
        ]);
    });

    it("measures a pair's share by its 3★+ videos, so Thin around them does not count", () => {
        const pairs = pairInsights(
            [pair("c", "d", 12, 10, INSIGHT_PAIR_HIGH_MIN, INSIGHT_PAIR_HIGH_MIN + 1)],
            names,
            new Set()
        );

        expect(pairs.map((p) => [p.a.name, p.b.name])).toEqual([["C", "D"]]);
    });

    it("leaves out a pair whose name has gone", () => {
        expect(pairInsights([pair("a", "x", 4, 4, 4)], names, new Set(["a", "x"]))).toEqual([]);
    });
});

describe("starPerformers", () => {
    it("counts favourites, and anyone who would make Maybe a favourite?", () => {
        const stars = starPerformers([
            stat("hearted", { favorite: true }),
            stat("liked", { rated: 8, rated4: INSIGHT_MAYBE_FAVORITE_MIN }),
            stat("plain", { rated: 8, rated4: 1 }),
        ]);

        expect([...stars].sort()).toEqual(["hearted", "liked"]);
    });
});

describe("frequentPairs", () => {
    const names = new Map([
        ["a", "A"],
        ["b", "B"],
        ["c", "C"],
    ]);

    it("ranks pairs by videos together, however they are rated, rated ones first on a tie", () => {
        const pairs = frequentPairs(
            [
                { a: "a", b: "b", videos: 5, rated: 0, ratingSum: 0, kept: 0, high: 0 },
                { a: "a", b: "c", videos: 9, rated: 2, ratingSum: 2, kept: 0, high: 0 },
                { a: "b", b: "c", videos: 5, rated: 1, ratingSum: 5, kept: 1, high: 1 },
                { a: "a", b: "x", videos: 50, rated: 0, ratingSum: 0, kept: 0, high: 0 },
                {
                    a: "b",
                    b: "a",
                    videos: INSIGHT_PAIR_MIN_ITEMS - 1,
                    rated: 0,
                    ratingSum: 0,
                    kept: 0,
                    high: 0,
                },
            ],
            names
        );

        expect(pairs.map((pair) => [pair.a.name, pair.b.name, pair.average])).toEqual([
            ["A", "C", 1],
            ["B", "C", 5],
            ["A", "B", null],
        ]);
    });
});

describe("keywordInsightLists", () => {
    const keyword = (tagId: string, rated: number, ratingSum: number) => ({
        tagId,
        name: tagId,
        videos: rated + 5,
        rated,
        ratingSum,
    });

    it("splits keywords above and below the person's own average, furthest first", () => {
        const lists = keywordInsightLists(
            [
                keyword("loved", 10, 50),
                keyword("liked", 10, 40),
                keyword("usual", 10, 30),
                keyword("disliked", 10, 15),
                keyword("thin", INSIGHT_KEYWORD_MIN_RATED - 1, 20),
            ],
            3
        );

        expect(lists.above.map((entry) => entry.tagId)).toEqual(["loved", "liked"]);
        expect(lists.below.map((entry) => entry.tagId)).toEqual(["disliked"]);
        expect(lists.above[0]?.average).toBe(5);
    });

    it("has none for somebody who rated nothing", () => {
        expect(keywordInsightLists([keyword("loved", 10, 50)], null)).toEqual({
            mean: null,
            above: [],
            below: [],
        });
    });
});

describe("performerFigures", () => {
    it("keeps performers with videos, most first, with their ratings 1★ to 5★", () => {
        const figures = performerFigures([
            stat("few", { videos: 2, rated1: 1, rated5: 1 }),
            stat("many", { videos: 9, rated3: 2, rated4: 3 }),
            stat("photos only", { videos: 0 }),
        ]);

        expect(figures.top.map((figure) => [figure.tagId, figure.ratings])).toEqual([
            ["many", [0, 0, 2, 3, 0]],
            ["few", [1, 0, 0, 0, 1]],
        ]);
        expect(figures.totalVideos).toBe(11);
    });
});

describe("keptMean and keptShare", () => {
    it("read the 3★+ ratings alone", () => {
        expect(keptMean([9, 9, 2, 1, 1])).toBe(3.75);
        expect(keptShare([9, 9, 2, 1, 1])).toBe(0.5);
        expect(keptMean([3, 3, 0, 0, 0])).toBeNull();
        expect(keptShare([0, 0, 0, 0, 0])).toBeNull();
    });
});

describe("tasteBand", () => {
    it("places a performer above, near or below the person's average, or not at all", () => {
        expect(tasteBand([0, 0, 0, 0, 10], 3.5)).toBe("above");
        expect(tasteBand([0, 0, 5, 5, 0], 3.5)).toBe("near");
        expect(tasteBand([0, 0, 10, 0, 0], 3.5)).toBe("below");
        expect(tasteBand([0, 0, 0, 0, 1], 3.5)).toBeNull();
        expect(tasteBand([0, 0, 0, 0, 10], null)).toBeNull();
    });

    it("reads only what is kept, so clearing out Thin recolours nobody", () => {
        expect(tasteBand([10, 10, 0, 0, 0], 3.5)).toBeNull();
        expect(tasteBand([20, 20, 4, 6, 0], 3.5)).toBe(tasteBand([0, 0, 4, 6, 0], 3.5));
    });
});

describe("coStarNetwork", () => {
    const pair = (a: string, b: string, videos: number) => ({
        a,
        b,
        videos,
        rated: 0,
        ratingSum: 0,
        kept: 0,
        high: 0,
    });

    it("draws pairs sharing enough, stars first, placed inside the square, the same each time", () => {
        const stats = ["a", "b", "c", "d", "e"].map((id) => stat(id));
        const pairs = [pair("a", "b", 5), pair("c", "d", 2), pair("d", "e", 1)];
        const network = coStarNetwork(pairs, stats, new Set(["c"]));

        expect(network.nodes.map((node) => node.tagId).sort()).toEqual(["a", "b", "c", "d"]);
        expect(network.edges.map((edge) => `${edge.a}:${edge.b}`)).toEqual(["c:d", "a:b"]);
        expect(network.nodes.find((node) => node.tagId === "c")?.star).toBe(true);

        for (const node of network.nodes) {
            expect(node.x).toBeGreaterThanOrEqual(0);
            expect(node.x).toBeLessThanOrEqual(1);
            expect(node.y).toBeGreaterThanOrEqual(0);
            expect(node.y).toBeLessThanOrEqual(1);
        }

        expect(coStarNetwork(pairs, stats, new Set(["c"]))).toEqual(network);
    });

    it("stops at the node limit", () => {
        const count = INSIGHT_NETWORK_NODES + 10;
        const stats = Array.from({ length: count }, (_, i) => stat(`p${i}`));
        const pairs = Array.from({ length: count - 1 }, (_, i) => pair(`p${i}`, `p${i + 1}`, 3));

        expect(coStarNetwork(pairs, stats, new Set()).nodes).toHaveLength(INSIGHT_NETWORK_NODES);
    });
});
