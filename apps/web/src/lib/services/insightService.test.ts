import { beforeEach, describe, expect, it, vi } from "vitest";

import {
    INSIGHT_SNAPSHOT_VERSION,
    NotFoundError,
    insightItemListKinds,
    insightListKinds,
    type InsightSnapshot,
    type InsightTagEntry,
    type InsightTagLists,
} from "@private-stock/core";

import type { AuthContext } from "../auth/withAuth";

/**
 * What a person may see of their Insights (§14i). The aggregates are tested against a real
 * database in `packages/db`; this is the narrowing in front of the stored snapshot -- put-away
 * entries, scopes, hearts pressed since the pass, items gone since -- and the faces put to it.
 */

let stored: { payloadJson: string; computedAt: string } | undefined;
let dismissed: Set<string>;
let favorites: Set<string>;
let visibleItems: Set<string>;
let requested: { kind: string; userId: string }[];
const tags = new Map([
    ["jane", { id: "jane", ownerId: null, domain: "cellar" }],
    ["gamer", { id: "gamer", ownerId: null, domain: "games" }],
]);

vi.mock("@private-stock/db", () => ({
    insightRepo: {
        findSnapshot: () => stored,
        dismissedKeys: () => dismissed,
        // Every put-away entry, as the join would give it: name and room from the tag.
        dismissals: () =>
            [...dismissed].map((key) => {
                const [list = "", tagId = ""] = key.split(":");
                const tag = tags.get(tagId);

                return {
                    list,
                    tagId,
                    name: tagId,
                    ownerId: tag?.ownerId ?? null,
                    domain: tag?.domain ?? "cellar",
                };
            }),
        dismiss: (_userId: string, list: string, tagId: string) =>
            dismissed.add(`${list}:${tagId}`),
        undismiss: (_userId: string, list: string, tagId: string) =>
            dismissed.delete(`${list}:${tagId}`),
    },
    jobRepo: {
        isLive: () => false,
        requestKind: (kind: string, userId: string) => requested.push({ kind, userId }),
    },
    tagRepo: { findById: (id: string) => tags.get(id) },
    userTagRepo: {
        favoritesAmong: (_userId: string, ids: string[]) =>
            new Set(ids.filter((id) => favorites.has(id))),
    },
    // A plan run in place: every read answers at once.
    read: function* (name: string, ids: string[]) {
        return name === "listByIds"
            ? ids.filter((id) => visibleItems.has(id)).map((id) => ({ id }))
            : [];
    },
    runNow: <T>(plan: Generator<unknown, T>): T => {
        let step = plan.next();

        while (!step.done) step = plan.next();

        return step.value;
    },
}));

vi.mock("./tagPictureService", () => ({
    picturesReads: function* (ids: readonly string[]) {
        return new Map(ids.map((id) => [id, { smallUrl: `/pic/${id}` }]));
    },
}));

vi.mock("./mediaService", () => ({
    listPage: function* (rows: { id: string }[]) {
        return rows;
    },
}));

vi.mock("./tagService", () => ({
    visibleTo: (tag: { ownerId: string | null; domain: string }, auth: AuthContext) =>
        (tag.ownerId === null || tag.ownerId === auth.userId) && tag.domain === auth.domain,
}));

const { getInsights, refreshInsights, setDismissed } = await import("./insightService");

const auth = (scopes: AuthContext["scopes"] = []): AuthContext => ({
    userId: "u1",
    email: "u1@example.test",
    displayName: "U1",
    scopes,
    accessibleRootIds: ["rc"],
    domain: "cellar",
    tokenEpoch: 0,
});

const entry = (tagId: string): InsightTagEntry => ({
    tagId,
    name: tagId,
    favorite: false,
    videos: 10,
    rated: 5,
    ratedLow: 0,
    average: 4.8,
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
    beloved: 0,
    hot: 0,
    rising: false,
    lastViewedAt: null,
    mentions: 0,
});

const lists = (ratedNotFavorite: InsightTagEntry[] = []): InsightTagLists => ({
    ...(Object.fromEntries(
        insightListKinds.map((list) => [list, []])
    ) as unknown as InsightTagLists),
    ratedNotFavorite,
});

const snapshot = (): InsightSnapshot => ({
    version: INSIGHT_SNAPSHOT_VERSION,
    inventory: {
        videos: 1,
        images: 0,
        clips: 0,
        captures: 0,
        videoDurationMs: 1000,
        bytes: 100,
        libraries: [],
        resolutions: [],
        orientations: [],
        codecs: [],
        ratings: [0, 0, 0, 0, 1],
        keywordRatings: [0, 0, 0, 0, 0],
        coverage: {
            rated: 1,
            watched: 1,
            withPerformer: 1,
            withKeyword: 0,
            hearted: 0,
            clipped: 0,
        },
        nameOrigins: {
            hand: 1,
            face: 0,
            onScreen: 0,
            filename: 0,
            namedOnly: 0,
            faceConfirmed: 0,
            onScreenConfirmed: 0,
            filenameConfirmed: 0,
        },
        diskByRating: { low: 30, lowInPile: 25, mid: 20, high: 40, unrated: 10, photos: 0 },
        savedByMonth: [],
        savedByDay: [],
        recordedByYear: [],
    },
    tags: { performer: lists([entry("jane"), entry("joan")]) },
    keywords: { mean: null, above: [], below: [] },
    pairs: [
        {
            a: { tagId: "jane", name: "jane" },
            b: { tagId: "joan", name: "joan" },
            videos: 4,
            rated: 3,
            high: 3,
            average: 5,
        },
    ],
    frequentPairs: [
        {
            a: { tagId: "jane", name: "jane" },
            b: { tagId: "joan", name: "joan" },
            videos: 4,
            rated: 3,
            high: 3,
            average: 5,
        },
    ],
    performerFigures: {
        top: [
            { tagId: "jane", name: "jane", favorite: false, videos: 4, ratings: [0, 0, 1, 1, 2] },
        ],
        totalVideos: 4,
    },
    network: {
        nodes: [{ tagId: "joan", name: "joan", star: true, videos: 4, x: 0.5, y: 0.5 }],
        edges: [],
    },
    items: {
        ...(Object.fromEntries(
            insightItemListKinds.map((list) => [list, { count: 0, bytes: 0, mediaIds: [] }])
        ) as unknown as InsightSnapshot["items"]),
        lovedUnseen: { count: 7, bytes: 0, mediaIds: ["m1", "gone", "m2"] },
    },
    backlog: { noPerformer: 0, cull: { items: 3, bytes: 300 } },
    review: { dupeGroups: 2, trashItems: 1, trashBytes: 10 },
});

beforeEach(() => {
    stored = { payloadJson: JSON.stringify(snapshot()), computedAt: "2026-11-30 10:00:00" };
    dismissed = new Set();
    favorites = new Set();
    visibleItems = new Set(["m1", "m2"]);
    requested = [];
});

describe("getInsights", () => {
    it("says there is nothing yet before the first pass", () => {
        stored = undefined;

        expect(getInsights(auth())).toEqual({
            computedAt: null,
            refreshing: false,
            insights: null,
        });
    });

    it("reads a snapshot of an older shape as none", () => {
        stored = { payloadJson: '{"version":3}', computedAt: "2026-11-30 10:00:00" };

        expect(getInsights(auth()).insights).toBeNull();
    });

    it("gives the time as an instant", () => {
        expect(getInsights(auth()).computedAt).toBe("2026-11-30T10:00:00Z");
    });

    it("leaves out entries the person put away, on that list only", () => {
        dismissed.add("ratedNotFavorite:jane");

        const names = getInsights(auth()).insights?.tags.performer.ratedNotFavorite.map(
            (row) => row.tagId
        );

        expect(names).toEqual(["joan"]);
    });

    it("lists what was put away in this room, with pictures, for bringing back", () => {
        dismissed.add("ratedNotFavorite:jane");
        // Lists that no longer exist are not offered back ("Consistently low-rated" went
        // 2026-12-21).
        dismissed.add("lowRated:gamer");
        dismissed.add("mostWatched:jane");

        expect(getInsights(auth()).insights?.dismissed).toEqual([
            {
                list: "ratedNotFavorite",
                tagId: "jane",
                name: "jane",
                pictureUrl: "/pic/jane",
                favorite: false,
            },
        ]);
    });

    it("shows a heart pressed since the pass, and each tag's picture", () => {
        favorites.add("joan");

        const rows = getInsights(auth()).insights?.tags.performer.ratedNotFavorite;

        expect(rows?.map((row) => [row.tagId, row.favorite, row.pictureUrl])).toEqual([
            ["jane", false, "/pic/jane"],
            ["joan", true, "/pic/joan"],
        ]);
    });

    it("reads the hearts again for the performers the charts draw", () => {
        favorites.add("jane");
        favorites.add("joan");

        const insights = getInsights(auth()).insights;

        expect(insights?.performerFigures.top[0]?.favorite).toBe(true);
        expect(insights?.network.nodes[0]?.favorite).toBe(true);
    });

    it("puts pictures to both halves of a pair", () => {
        const pair = getInsights(auth()).insights?.pairs[0];

        expect([pair?.a.pictureUrl, pair?.b.pictureUrl]).toEqual(["/pic/jane", "/pic/joan"]);
    });

    it("says which half of a pair is a favourite, as read now", () => {
        favorites.add("joan");

        const pair = getInsights(auth()).insights?.pairs[0];

        expect([pair?.a.favorite, pair?.b.favorite]).toEqual([false, true]);
    });

    it("shows an item list's tiles in order, leaving out items gone since the pass", () => {
        const strip = getInsights(auth()).insights?.items.lovedUnseen;

        expect(strip?.count).toBe(7);
        expect(strip?.items.map((item) => item.id)).toEqual(["m1", "m2"]);
    });

    it("shows the cull only to someone who may delete, and Review only to an admin", () => {
        const plain = getInsights(auth()).insights;
        const deleter = getInsights(auth(["delete"])).insights;
        const admin = getInsights(auth(["admin"])).insights;

        expect([plain?.backlog.cull, plain?.review]).toEqual([null, null]);
        expect([deleter?.backlog.cull, deleter?.review]).toEqual([{ items: 3, bytes: 300 }, null]);
        expect([admin?.backlog.cull, admin?.review]).toEqual([
            null,
            { dupeGroups: 2, trashItems: 1, trashBytes: 10 },
        ]);
    });

    it("folds the 1-2★ bytes into the 3★ on the waffle for someone who may not delete", () => {
        const plain = getInsights(auth()).insights?.inventory.diskByRating;
        const deleter = getInsights(auth(["delete"])).insights?.inventory.diskByRating;

        expect([plain?.low, plain?.lowInPile, plain?.mid]).toEqual([null, null, 50]);
        expect([deleter?.low, deleter?.lowInPile, deleter?.mid]).toEqual([30, 25, 20]);
    });
});

describe("refreshInsights", () => {
    it("asks for a pass on the person's behalf", () => {
        refreshInsights(auth());

        expect(requested).toEqual([{ kind: "insights", userId: "u1" }]);
    });
});

describe("setDismissed", () => {
    it("puts away and brings back an entry for a tag in the room", () => {
        setDismissed({ list: "ratedNotFavorite", tagId: "jane" }, true, auth());
        expect(dismissed).toEqual(new Set(["ratedNotFavorite:jane"]));

        setDismissed({ list: "ratedNotFavorite", tagId: "jane" }, false, auth());
        expect(dismissed).toEqual(new Set());
    });

    it("treats a tag of another room, or none, as not found", () => {
        expect(() =>
            setDismissed({ list: "ratedNotFavorite", tagId: "gamer" }, true, auth())
        ).toThrow(NotFoundError);
        expect(() =>
            setDismissed({ list: "ratedNotFavorite", tagId: "nobody" }, true, auth())
        ).toThrow(NotFoundError);
    });
});
