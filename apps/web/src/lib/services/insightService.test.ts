import { beforeEach, describe, expect, it, vi } from "vitest";

import {
    INSIGHT_SNAPSHOT_VERSION,
    NotFoundError,
    type InsightSnapshot,
    type InsightTagEntry,
    type InsightTagLists,
} from "@private-stock/core";

import type { AuthContext } from "../auth/withAuth";

/**
 * What a person may see of their Insights (§14i). The aggregates are tested against a real
 * database in `packages/db`; this is the narrowing in front of the stored snapshot -- put-away
 * entries, scopes, and hearts pressed since the pass.
 */

let stored: { payloadJson: string; computedAt: string } | undefined;
let dismissed: Set<string>;
let favorites: Set<string>;
let requested: { kind: string; userId: string }[];
const tags = new Map([
    ["jane", { id: "jane", ownerId: null, domain: "cellar" }],
    ["gamer", { id: "gamer", ownerId: null, domain: "games" }],
]);

vi.mock("@private-stock/db", () => ({
    insightRepo: {
        findSnapshot: () => stored,
        dismissedKeys: () => dismissed,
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
    userTagRepo: { isFavorite: (_userId: string, tagId: string) => favorites.has(tagId) },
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
    items: 10,
    rated: 5,
    average: 4.8,
    unwatched: 0,
    lastViewedAt: null,
});

const lists = (ratedNotFavorite: InsightTagEntry[] = []): InsightTagLists => ({
    ratedNotFavorite,
    favoritesFew: [],
    favoritesCold: [],
    favoritesUnwatched: [],
    lowRated: [],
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
        coverage: { rated: 1, watched: 1, withPerformer: 1 },
        addedByMonth: [],
    },
    tags: { performer: lists([entry("jane"), entry("joan")]), source: lists() },
    backlog: {
        watchedOftenUnrated: 0,
        neverOpened: 0,
        noPerformer: 0,
        cull: { items: 3, bytes: 300 },
    },
    review: { dupeGroups: 2, trashItems: 1, trashBytes: 10 },
});

beforeEach(() => {
    stored = { payloadJson: JSON.stringify(snapshot()), computedAt: "2026-11-30 10:00:00" };
    dismissed = new Set();
    favorites = new Set();
    requested = [];
});

describe("getInsights", () => {
    it("says there is nothing yet before the first pass", () => {
        stored = undefined;

        expect(getInsights(auth())).toEqual({
            computedAt: null,
            refreshing: false,
            snapshot: null,
        });
    });

    it("reads a snapshot of an older shape as none", () => {
        stored = { payloadJson: '{"version":0}', computedAt: "2026-11-30 10:00:00" };

        expect(getInsights(auth()).snapshot).toBeNull();
    });

    it("gives the time as an instant", () => {
        expect(getInsights(auth()).computedAt).toBe("2026-11-30T10:00:00Z");
    });

    it("leaves out entries the person put away, on that list only", () => {
        dismissed.add("ratedNotFavorite:jane");

        const names = getInsights(auth()).snapshot?.tags.performer.ratedNotFavorite.map(
            (row) => row.tagId
        );

        expect(names).toEqual(["joan"]);
    });

    it("shows a heart pressed since the pass", () => {
        favorites.add("joan");

        const rows = getInsights(auth()).snapshot?.tags.performer.ratedNotFavorite;

        expect(rows?.map((row) => [row.tagId, row.favorite])).toEqual([
            ["jane", false],
            ["joan", true],
        ]);
    });

    it("shows the cull only to someone who may delete, and Review only to an admin", () => {
        const plain = getInsights(auth()).snapshot;
        const deleter = getInsights(auth(["delete"])).snapshot;
        const admin = getInsights(auth(["admin"])).snapshot;

        expect([plain?.backlog.cull, plain?.review]).toEqual([null, null]);
        expect([deleter?.backlog.cull, deleter?.review]).toEqual([{ items: 3, bytes: 300 }, null]);
        expect([admin?.backlog.cull, admin?.review]).toEqual([
            null,
            { dupeGroups: 2, trashItems: 1, trashBytes: 10 },
        ]);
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
