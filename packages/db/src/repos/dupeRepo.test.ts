import Database from "better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { initializeDatabase } from "../init.js";

/**
 * The bookkeeping an incremental clustering pass rests on (§10b).
 *
 * The pass stopped comparing the whole library against itself and now only seeds with items
 * that have never been compared. That is only correct because comparison is symmetric and
 * because anything a new item touches is pulled back in and re-clustered — so what these
 * tests cover is the selection of seeds, and the lookup that finds the groups a merge has to
 * absorb. Get either wrong and the review queue shows the same files in two groups, which is
 * not an error anything would report.
 */

let db: Database.Database;

vi.mock("../db", async () => {
    const BetterSqlite3 = (await import("better-sqlite3")).default;
    const instance = new BetterSqlite3(":memory:");
    instance.pragma("foreign_keys = ON");

    return { db: instance, getDb: () => instance };
});

const dupeRepo = await import("./dupeRepo.js");
const { db: sharedDb } = await import("../db.js");

/** The libraries a reader of the queue may see: the one every item here is in. */
const R = ["r1"];

beforeEach(() => {
    db = sharedDb as unknown as Database.Database;
    initializeDatabase(db);
    db.exec(`
        DELETE FROM "DupeMember"; DELETE FROM "DupeGroup"; DELETE FROM "DupeClustered";
        DELETE FROM "PhashImage"; DELETE FROM "PhashVideo";
        DELETE FROM "MediaFileLink"; DELETE FROM "MediaFile"; DELETE FROM "Media";
        DELETE FROM "MediaRoot";
    `);
    db.prepare(
        `INSERT INTO "MediaRoot" ("id", "path", "label", "enabled", "updatedAt")
         VALUES ('r1', '/media/v', 'Videos', 1, CURRENT_TIMESTAMP)`
    ).run();
});

/** An item with an original file, optionally carrying a content hash or a perceptual one. */
const givenMedia = (
    id: string,
    options: { contentHash?: string; imageHash?: boolean; addedMinutesAgo?: number } = {}
): string => {
    db.prepare(
        `INSERT INTO "Media" ("id", "kind", "addedAt", "updatedAt")
         VALUES (?, 'image', datetime('now', ?), CURRENT_TIMESTAMP)`
    ).run(id, `-${options.addedMinutesAgo ?? 0} minutes`);

    db.prepare(
        `INSERT INTO "MediaFile" ("id", "rootId", "relPath", "size", "mtime", "quickHash",
                                  "contentHash", "state", "classification", "lastSeenAt",
                                  "updatedAt")
         VALUES (?, 'r1', ?, 10, CURRENT_TIMESTAMP, ?, ?, 'active', 'media',
                 CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
    ).run(`f-${id}`, `${id}.jpg`, `q-${id}`, options.contentHash ?? null);

    db.prepare(
        `INSERT INTO "MediaFileLink" ("id", "mediaId", "fileId", "role")
         VALUES (?, ?, ?, 'original')`
    ).run(`l-${id}`, id, `f-${id}`);

    if (options.imageHash) {
        db.prepare(
            `INSERT INTO "PhashImage" ("mediaId", "hash", "band0", "band1", "band2", "band3",
                                       "band4", "band5", "band6", "band7")
             VALUES (?, X'0011223344556677', 0, 0, 0, 0, 0, 0, 0, 0)`
        ).run(id);
    }

    return id;
};

describe("seedsNeedingClustering", () => {
    it("offers an item that has a hash and has never been compared", () => {
        givenMedia("m1", { imageHash: true });

        expect(dupeRepo.seedsNeedingClustering()).toEqual(["m1"]);
    });

    it("ignores an item with nothing to compare", () => {
        givenMedia("m1");

        expect(dupeRepo.seedsNeedingClustering()).toEqual([]);
    });

    /**
     * The whole basis of the incremental pass. Comparison is symmetric, so an item already
     * compared against the library would only rediscover the pairs it found the first time.
     */
    it("stops offering an item once it has been compared", () => {
        givenMedia("m1", { imageHash: true });
        dupeRepo.markClustered(["m1"]);

        expect(dupeRepo.seedsNeedingClustering()).toEqual([]);
    });

    it("counts a content hash alone, since exact duplicates need no perceptual hash", () => {
        givenMedia("m1", { contentHash: "abc" });

        expect(dupeRepo.seedsNeedingClustering()).toEqual(["m1"]);
    });

    it("offers the newest first, like everything else the queue does", () => {
        givenMedia("old", { imageHash: true, addedMinutesAgo: 60 });
        givenMedia("new", { imageHash: true, addedMinutesAgo: 1 });

        expect(dupeRepo.seedsNeedingClustering()).toEqual(["new", "old"]);
    });

    it("respects its limit, so one pass stays bounded however large the library is", () => {
        for (let i = 0; i < 5; i += 1) {
            givenMedia(`m${i}`, { imageHash: true });
        }

        expect(dupeRepo.seedsNeedingClustering(2)).toHaveLength(2);
    });

    /**
     * Marking is idempotent because a pass can be reclaimed and run twice — the heartbeat
     * window is sixty seconds and a pass is not guaranteed to be shorter.
     */
    it("can be marked twice without complaint", () => {
        givenMedia("m1", { imageHash: true });
        dupeRepo.markClustered(["m1"]);

        expect(() => dupeRepo.markClustered(["m1"])).not.toThrow();
    });

    it("forgets every mark when the thresholds change", () => {
        givenMedia("m1", { imageHash: true });
        dupeRepo.markClustered(["m1"]);

        expect(dupeRepo.clearClustered()).toBe(1);
        expect(dupeRepo.seedsNeedingClustering()).toEqual(["m1"]);
    });
});

describe("groupsContaining", () => {
    /**
     * The lookup that keeps clustering transitive across passes. A new item linking two
     * items that were in separate groups has to merge those groups; without this the pass
     * writes a third group overlapping both and the same files appear twice in review.
     */
    it("finds every group any of the named items belongs to", () => {
        givenMedia("a");
        givenMedia("b");
        givenMedia("c");
        givenMedia("d");

        const left = dupeRepo.upsertGroup({
            kind: "near",
            members: [
                { mediaId: "a", distance: 1 },
                { mediaId: "b", distance: 1 },
            ],
        });
        const right = dupeRepo.upsertGroup({
            kind: "near",
            members: [
                { mediaId: "c", distance: 1 },
                { mediaId: "d", distance: 1 },
            ],
        });

        // A new item linking b and c must pull both groups in.
        const found = dupeRepo.groupsContaining(["b", "c"]).map((group) => group.id);

        expect(new Set(found)).toEqual(new Set([left, right]));
    });

    it("finds nothing for items in no group", () => {
        givenMedia("a");

        expect(dupeRepo.groupsContaining(["a"])).toEqual([]);
    });

    it("is empty rather than a syntax error for an empty list", () => {
        // An IN () with no placeholders is not valid SQL; the guard is load-bearing.
        expect(dupeRepo.groupsContaining([])).toEqual([]);
        expect(dupeRepo.membersOf([])).toEqual([]);
        expect(dupeRepo.deleteGroups([])).toBe(0);
        expect(dupeRepo.exactDuplicateSetsFor([])).toEqual([]);
    });
});

describe("exactDuplicateSetsFor", () => {
    it("finds the whole set a seed belongs to, not just the seed", () => {
        givenMedia("a", { contentHash: "same" });
        givenMedia("b", { contentHash: "same" });
        givenMedia("c", { contentHash: "same" });

        const sets = dupeRepo.exactDuplicateSetsFor(["a"]);

        expect(sets).toHaveLength(1);
        expect(new Set(sets[0])).toEqual(new Set(["a", "b", "c"]));
    });

    it("says nothing about a file whose hash is unique", () => {
        givenMedia("a", { contentHash: "one" });
        givenMedia("b", { contentHash: "two" });

        expect(dupeRepo.exactDuplicateSetsFor(["a"])).toEqual([]);
    });

    it("ignores a file that is no longer active", () => {
        givenMedia("a", { contentHash: "same" });
        givenMedia("b", { contentHash: "same" });
        db.prepare(`UPDATE "MediaFile" SET "state" = 'trashed' WHERE "id" = 'f-b'`).run();

        expect(dupeRepo.exactDuplicateSetsFor(["a"])).toEqual([]);
    });
});

describe("deleteGroups", () => {
    it("removes the group and its members", () => {
        givenMedia("a");
        givenMedia("b");

        const id = dupeRepo.upsertGroup({
            kind: "near",
            members: [
                { mediaId: "a", distance: 1 },
                { mediaId: "b", distance: 1 },
            ],
        });

        expect(dupeRepo.deleteGroups([id])).toBe(1);
        expect(dupeRepo.findGroup(id)).toBeUndefined();
        expect(dupeRepo.listMembers(id)).toEqual([]);
    });
});

describe("upsertGroup guards", () => {
    /**
     * `UNIQUE (groupId, mediaId)` would turn this into a thrown constraint that fails the
     * whole clustering job. A group listing the same file twice is what the review screen
     * must never show, so it is made impossible to express rather than merely unlikely.
     */
    it("never writes the same item into a group twice", () => {
        givenMedia("a");
        givenMedia("b");

        const id = dupeRepo.upsertGroup({
            kind: "near",
            members: [
                { mediaId: "a", distance: 1 },
                { mediaId: "a", distance: 2 },
                { mediaId: "b", distance: 1 },
            ],
        });

        expect(
            dupeRepo
                .listMembers(id)
                .map((m) => m.mediaId)
                .sort()
        ).toEqual(["a", "b"]);
    });

    it("refuses a group that is not two distinct items", () => {
        givenMedia("a");

        expect(
            dupeRepo.upsertGroup({
                kind: "near",
                members: [
                    { mediaId: "a", distance: 0 },
                    { mediaId: "a", distance: 0 },
                ],
            })
        ).toBe("");

        expect((db.prepare(`SELECT count(*) AS n FROM "DupeGroup"`).get() as { n: number }).n).toBe(
            0
        );
    });
});

describe("pruneSubsumed", () => {
    const groupOf = (kind: "near" | "exact", ids: string[]): string =>
        dupeRepo.upsertGroup({
            kind,
            members: ids.map((mediaId) => ({ mediaId, distance: 1 })),
        });

    beforeEach(() => {
        for (const id of ["a", "b", "c", "d"]) {
            givenMedia(id);
        }
    });

    /**
     * The regression, and it was not hypothetical: one item was left in ten overlapping near
     * groups of two, three, four, five, six, seven, eight and nine members, each written as
     * the previous one grew and none of them removed.
     */
    it("removes a group whose members are all in a larger one", () => {
        const small = groupOf("near", ["a", "b"]);
        const large = groupOf("near", ["a", "b", "c"]);

        expect(dupeRepo.pruneSubsumed()).toBe(1);
        expect(dupeRepo.findGroup(small)).toBeUndefined();
        expect(dupeRepo.findGroup(large)).toBeDefined();
    });

    it("collapses a chain of grown groups down to the largest", () => {
        groupOf("near", ["a", "b"]);
        groupOf("near", ["a", "b", "c"]);
        const largest = groupOf("near", ["a", "b", "c", "d"]);

        expect(dupeRepo.pruneSubsumed()).toBe(2);
        expect(dupeRepo.findGroup(largest)).toBeDefined();
    });

    it("leaves groups that merely overlap alone", () => {
        // Neither contains the other, so both are real and the reviewer needs to see both.
        const left = groupOf("near", ["a", "b"]);
        const right = groupOf("near", ["b", "c"]);

        expect(dupeRepo.pruneSubsumed()).toBe(0);
        expect(dupeRepo.findGroup(left)).toBeDefined();
        expect(dupeRepo.findGroup(right)).toBeDefined();
    });

    /**
     * An exact group and a near group over the same files answer different questions (§10),
     * so one must never swallow the other.
     */
    it("never lets one kind subsume the other", () => {
        const near = groupOf("near", ["a", "b"]);
        const exact = groupOf("exact", ["a", "b", "c"]);

        expect(dupeRepo.pruneSubsumed()).toBe(0);
        expect(dupeRepo.findGroup(near)).toBeDefined();
        expect(dupeRepo.findGroup(exact)).toBeDefined();
    });

    it("keeps exactly one of two identical groups, deterministically", () => {
        const first = groupOf("near", ["a", "b"]);
        // upsertGroup returns the existing id for an identical set, so force a second row.
        db.prepare(
            `INSERT INTO "DupeGroup" ("id", "kind", "updatedAt")
             VALUES ('zzz', 'near', CURRENT_TIMESTAMP)`
        ).run();
        db.prepare(
            `INSERT INTO "DupeMember" ("id", "groupId", "mediaId") VALUES
                 ('x1', 'zzz', 'a'), ('x2', 'zzz', 'b')`
        ).run();

        expect(dupeRepo.pruneSubsumed()).toBe(1);
        // The lower id survives, whichever way the planner walked the tables.
        expect(dupeRepo.findGroup(first < "zzz" ? first : "zzz")).toBeDefined();
    });

    it("finds nothing to do in a healthy library", () => {
        groupOf("near", ["a", "b"]);
        groupOf("near", ["c", "d"]);

        expect(dupeRepo.pruneSubsumed()).toBe(0);
    });
});

describe("mergeOverlapping", () => {
    const groupOf = (kind: "near" | "exact", ids: string[]): string =>
        dupeRepo.upsertGroup({
            kind,
            members: ids.map((mediaId) => ({ mediaId, distance: 1 })),
        });

    beforeEach(() => {
        for (const id of ["a", "b", "c", "d", "e"]) {
            givenMedia(id);
        }
    });

    /**
     * The case `pruneSubsumed` cannot touch, and should not: neither group contains the
     * other. The live library held two nine-member groups sharing eight members and differing
     * by one -- one group of ten, written twice as it grew.
     */
    it("folds two groups that share a member into one", () => {
        groupOf("near", ["a", "b", "c"]);
        groupOf("near", ["c", "d", "e"]);

        expect(dupeRepo.mergeOverlapping()).toBe(1);

        const groups = db.prepare(`SELECT "id" FROM "DupeGroup"`).all() as { id: string }[];
        expect(groups).toHaveLength(1);
        expect(
            dupeRepo
                .listMembers(groups[0].id)
                .map((m) => m.mediaId)
                .sort()
        ).toEqual(["a", "b", "c", "d", "e"]);
    });

    /** Each merge can create another overlap, so one pass has to reach a fixed point. */
    it("keeps going until the groups are disjoint", () => {
        groupOf("near", ["a", "b"]);
        groupOf("near", ["b", "c"]);
        groupOf("near", ["c", "d"]);

        dupeRepo.mergeOverlapping();

        const groups = db.prepare(`SELECT "id" FROM "DupeGroup"`).all() as { id: string }[];
        expect(groups).toHaveLength(1);
        expect(dupeRepo.listMembers(groups[0].id)).toHaveLength(4);
    });

    /**
     * An exact group and a near group over the same files answer different questions (§10),
     * so sharing a member between them is expected rather than a fault.
     */
    it("never merges across kinds", () => {
        groupOf("near", ["a", "b"]);
        groupOf("exact", ["b", "c"]);

        expect(dupeRepo.mergeOverlapping()).toBe(0);
        expect(db.prepare(`SELECT count(*) AS n FROM "DupeGroup"`).get()).toEqual({ n: 2 });
    });

    it("leaves disjoint groups alone", () => {
        groupOf("near", ["a", "b"]);
        groupOf("near", ["c", "d"]);

        expect(dupeRepo.mergeOverlapping()).toBe(0);
    });

    /**
     * A group somebody approved is not the group they looked at once it has grown, so the
     * survivor goes back into the queue rather than quietly carrying an approval of a
     * smaller set.
     */
    it("un-reviews a group that actually gained members", () => {
        const left = groupOf("near", ["a", "b"]);
        groupOf("near", ["b", "c"]);
        dupeRepo.markReviewed(left, true);

        dupeRepo.mergeOverlapping();

        const survivor = (db.prepare(`SELECT "id" FROM "DupeGroup"`).get() as { id: string }).id;
        expect(dupeRepo.findGroup(survivor)?.reviewed).toBeNull();
    });

    it("stops at its bound rather than looping for ever", () => {
        groupOf("near", ["a", "b"]);
        groupOf("near", ["b", "c"]);
        groupOf("near", ["c", "d"]);

        expect(dupeRepo.mergeOverlapping(1)).toBe(1);
    });
});

describe("counting the queue", () => {
    /**
     * A group whose other copies have gone is not a duplicate any more, and is never shown. It
     * used to be counted anyway: "Reviewed · 1" over a tab with nothing on it.
     */
    it("leaves out a group with fewer than two copies still in the library", () => {
        for (const id of ["a", "b", "c", "d"]) givenMedia(id);

        const live = dupeRepo.upsertGroup({
            kind: "exact",
            members: [
                { mediaId: "a", distance: 0 },
                { mediaId: "b", distance: 0 },
            ],
        });
        const emptied = dupeRepo.upsertGroup({
            kind: "exact",
            members: [
                { mediaId: "c", distance: 0 },
                { mediaId: "d", distance: 0 },
            ],
        });

        db.prepare(`UPDATE "MediaFile" SET "state" = 'trashed' WHERE "id" = 'f-d'`).run();
        dupeRepo.markReviewedMany([live, emptied], true);

        expect(dupeRepo.countGroups({ reviewed: true, rootIds: R })).toBe(1);
        expect(
            dupeRepo.listGroups({ reviewed: true, rootIds: R }).map((group) => group.id)
        ).toEqual([live]);

        dupeRepo.markReviewedMany([live, emptied], false);

        expect(dupeRepo.countGroups({ kind: "exact", rootIds: R })).toBe(1);
    });

    /** The review queues open on videos (§10c): a group is filtered whole, by its members' kind. */
    it("filters and counts groups by what they are groups of", () => {
        for (const id of ["a", "b", "c", "d"]) givenMedia(id);
        db.prepare(`UPDATE "Media" SET "kind" = 'video' WHERE "id" IN ('c', 'd')`).run();

        const photos = dupeRepo.upsertGroup({
            kind: "exact",
            members: [
                { mediaId: "a", distance: 0 },
                { mediaId: "b", distance: 0 },
            ],
        });
        const videos = dupeRepo.upsertGroup({
            kind: "near",
            members: [
                { mediaId: "c", distance: 3 },
                { mediaId: "d", distance: 3 },
            ],
        });

        expect(
            dupeRepo.listGroups({ media: "video", rootIds: R }).map((group) => group.id)
        ).toEqual([videos]);
        expect(
            dupeRepo.listGroups({ media: "image", rootIds: R }).map((group) => group.id)
        ).toEqual([photos]);
        expect(dupeRepo.countGroups({ media: "video", rootIds: R })).toBe(1);
        expect(dupeRepo.countGroups({ rootIds: R })).toBe(2);
        expect(dupeRepo.countGroups({ kind: "near", media: "video", rootIds: R })).toBe(1);
        expect(dupeRepo.pendingIdenticalCopies(R, "video")).toEqual([]);
        expect(dupeRepo.pendingIdenticalCopies(R, "image")).toHaveLength(2);
    });

    /** Identical files look alike too, so they have a group of each kind; one tab shows them. */
    describe("an item under one tab at a time", () => {
        const group = (kind: "exact" | "near", ids: string[]): string =>
            dupeRepo.upsertGroup({
                kind,
                members: ids.map((mediaId) => ({ mediaId, distance: 0 })),
            });
        const listed = (kind: "exact" | "near", reviewed = false): string[] => {
            const ids = dupeRepo.listGroups({ kind, reviewed, rootIds: R }).map((row) => row.id);

            expect(dupeRepo.countGroups({ kind, reviewed, rootIds: R })).toBe(ids.length);

            return ids;
        };

        it("never lists identical files as look-alikes, decided or not", () => {
            givenMedia("a", { contentHash: "same" });
            givenMedia("b", { contentHash: "same" });
            const exact = group("exact", ["a", "b"]);
            const near = group("near", ["a", "b"]);

            expect(listed("exact")).toEqual([exact]);
            expect(listed("near")).toEqual([]);

            dupeRepo.markReviewed(exact, true);
            expect(listed("near")).toEqual([]);

            dupeRepo.markReviewed(near, true);
            expect(listed("near", true)).toEqual([]);
        });

        it("holds a look-alike group until its identical copies are decided", () => {
            givenMedia("a", { contentHash: "same" });
            givenMedia("b", { contentHash: "same" });
            givenMedia("c", { contentHash: "other" });
            const exact = group("exact", ["a", "b"]);
            const near = group("near", ["a", "b", "c"]);

            expect(listed("near")).toEqual([]);

            // Both kept: the look-alike question is still open.
            dupeRepo.markReviewed(exact, true);
            expect(listed("near")).toEqual([near]);

            // Or one trashed, which leaves the identical group with nothing to decide.
            dupeRepo.markReviewed(exact, false);
            db.prepare(`UPDATE "MediaFile" SET "state" = 'trashed' WHERE "id" = 'f-b'`).run();
            expect(listed("exact")).toEqual([]);
            expect(listed("near")).toEqual([near]);
        });

        it("leaves look-alikes with no identical copy alone, hashed or not", () => {
            givenMedia("a", { contentHash: "one" });
            givenMedia("b");
            givenMedia("c");
            givenMedia("x", { contentHash: "same" });
            givenMedia("y", { contentHash: "same" });
            group("exact", ["x", "y"]);
            const near = group("near", ["a", "b", "c"]);

            expect(listed("near")).toEqual([near]);
        });
    });
});

describe("tilePrintedVideos", () => {
    const givenVideo = (
        id: string,
        options: { durationMs: number; printed?: boolean; fileState?: string }
    ): void => {
        givenMedia(id);
        db.prepare(`UPDATE "Media" SET "kind" = 'video', "durationMs" = ? WHERE "id" = ?`).run(
            options.durationMs,
            id
        );
        db.prepare(`UPDATE "MediaFile" SET "state" = ? WHERE "id" = ?`).run(
            options.fileState ?? "active",
            `f-${id}`
        );

        if (options.printed ?? true) {
            db.prepare(
                `INSERT INTO "MediaStage" ("mediaId", "stage", "state") VALUES (?, 'tileprint', 'done')`
            ).run(id);
        }
    };

    beforeEach(() => {
        db.exec(`DELETE FROM "MediaStage"`);
    });

    it("lists printed videos with an active original, shortest first", () => {
        givenVideo("long", { durationMs: 90_000 });
        givenVideo("short", { durationMs: 30_000 });
        givenVideo("unprinted", { durationMs: 40_000, printed: false });
        givenVideo("gone", { durationMs: 50_000, fileState: "missing" });

        expect(dupeRepo.tilePrintedVideos()).toEqual([
            { mediaId: "short", durationMs: 30_000, room: "cellar" },
            { mediaId: "long", durationMs: 90_000, room: "cellar" },
        ]);
    });
});

describe("forgetClustered", () => {
    it("offers the item as a seed again, and leaves the others marked", () => {
        givenMedia("m1", { imageHash: true });
        givenMedia("m2", { imageHash: true });
        dupeRepo.markClustered(["m1", "m2"]);

        dupeRepo.forgetClustered("m1");

        expect(dupeRepo.seedsNeedingClustering()).toEqual(["m1"]);
    });
});

/**
 * Sorting a look-alike group (§10i). The five-copy example: A and B one thing, C and D another,
 * E a third.
 */
describe("recordSorting", () => {
    const sets = [["A", "B"], ["C", "D"], ["E"]];
    const pairs = (): dupeRepo.DupeVerdictRow[] => [
        { aId: "A", bId: "B", verdict: "same" },
        { aId: "C", bId: "D", verdict: "same" },
        ...["C", "D", "E"].flatMap((other) => [
            { aId: "A", bId: other, verdict: "different" as const },
            { aId: "B", bId: other, verdict: "different" as const },
        ]),
        { aId: "C", bId: "E", verdict: "different" },
        { aId: "D", bId: "E", verdict: "different" },
    ];

    beforeEach(() => {
        db.exec(`DELETE FROM "DupeVerdict"; DELETE FROM "User"`);
        db.prepare(
            `INSERT INTO "User" ("id", "email", "displayName", "password", "updatedAt")
             VALUES ('u1', 'a@b.c', 'Admin', 'x', CURRENT_TIMESTAMP)`
        ).run();

        for (const id of ["A", "B", "C", "D", "E"]) givenMedia(id, { imageHash: true });
    });

    const sortFive = (decisionId = "d1"): (string | null)[] => {
        const groupId = dupeRepo.upsertGroup({
            kind: "near",
            members: ["A", "B", "C", "D", "E"].map((mediaId) => ({ mediaId, distance: 9 })),
        });

        return dupeRepo.recordSorting({
            groupId,
            decisionId,
            userId: "u1",
            verdicts: pairs(),
            sets,
        });
    };

    it("replaces the group with one per set of two or more", () => {
        const [first, second, alone] = sortFive();

        expect(alone).toBeNull();
        expect(
            dupeRepo
                .membersOf([first!])
                .map((row) => row.mediaId)
                .sort()
        ).toEqual(["A", "B"]);
        expect(
            dupeRepo
                .membersOf([second!])
                .map((row) => row.mediaId)
                .sort()
        ).toEqual(["C", "D"]);
        expect(dupeRepo.groupsContaining(["E"])).toEqual([]);
    });

    it("keeps every pair's verdict, and the members' distances", () => {
        const [first] = sortFive();

        expect(dupeRepo.verdictsAmong(["A", "B", "C", "D", "E"])).toHaveLength(10);
        expect(dupeRepo.listMembers(first!).map((row) => row.distance)).toEqual([9, 9]);
    });

    it("lists the decision with who made it, and takes it back whole", () => {
        sortFive();
        dupeRepo.markClustered(["A", "B", "C", "D", "E"]);

        expect(dupeRepo.listApartDecisions(R, 10, 0)).toEqual([
            expect.objectContaining({ decisionId: "d1", decidedBy: "Admin", pairs: 10 }),
        ]);

        expect(dupeRepo.undoDecision("d1").sort()).toEqual(["A", "B", "C", "D", "E"]);
        expect(dupeRepo.verdictsAmong(["A", "B", "C", "D", "E"])).toEqual([]);
        // Compared again on the next pass, which is what regroups them.
        expect(dupeRepo.seedsNeedingClustering().sort()).toEqual(["A", "B", "C", "D", "E"]);
        expect(dupeRepo.countApartDecisions(R)).toBe(0);
    });

    it("gives a pair said again to the later decision", () => {
        sortFive("d1");

        const groupId = dupeRepo.groupsContaining(["A"])[0]!.id;

        dupeRepo.recordSorting({
            groupId,
            decisionId: "d2",
            userId: "u1",
            verdicts: [{ aId: "A", bId: "B", verdict: "different" }],
            sets: [["A"], ["B"]],
        });

        expect(dupeRepo.verdictsOf("d2")).toEqual([{ aId: "A", bId: "B", verdict: "different" }]);
        expect(dupeRepo.verdictsOf("d1")).toHaveLength(9);
    });
});

/**
 * A group is of one room (§21). Clustering keeps it so; these are the reads that hold to it even
 * for a group that does not -- one written before rooms, or by a route nobody predicted.
 */
describe("rooms", () => {
    beforeEach(() => {
        db.prepare(
            `INSERT INTO "MediaRoot" ("id", "path", "label", "enabled", "domain", "updatedAt")
             VALUES ('r2', '/media/g', 'Games', 1, 'games', CURRENT_TIMESTAMP)`
        ).run();
    });

    const inGames = (id: string): void => {
        db.prepare(`UPDATE "MediaFile" SET "rootId" = 'r2' WHERE "id" = ?`).run(`f-${id}`);
    };

    it("says which room each item is in, by its original's library", () => {
        givenMedia("a");
        givenMedia("b");
        inGames("b");

        expect([...dupeRepo.roomsOf(["a", "b", "nothing"])].sort()).toEqual([
            ["a", "cellar"],
            ["b", "games"],
        ]);
    });

    it("lists and counts a group only for the room its copies are in", () => {
        for (const id of ["a", "b", "c", "d"]) givenMedia(id);
        inGames("c");
        inGames("d");

        const cellar = dupeRepo.upsertGroup({
            kind: "exact",
            members: [
                { mediaId: "a", distance: 0 },
                { mediaId: "b", distance: 0 },
            ],
        });
        const games = dupeRepo.upsertGroup({
            kind: "exact",
            members: [
                { mediaId: "c", distance: 0 },
                { mediaId: "d", distance: 0 },
            ],
        });

        expect(dupeRepo.listGroups({ rootIds: ["r1"] }).map((group) => group.id)).toEqual([cellar]);
        expect(dupeRepo.listGroups({ rootIds: ["r2"] }).map((group) => group.id)).toEqual([games]);
        expect(dupeRepo.countGroups({ kind: "exact", rootIds: ["r2"] })).toBe(1);
        expect([...dupeRepo.groupIdsIn([cellar, games], ["r1"])]).toEqual([cellar]);
        expect(
            dupeRepo
                .pendingIdenticalCopies(["r1"])
                .map((row) => row.mediaId)
                .sort()
        ).toEqual(["a", "b"]);
    });

    it("shows neither room a group that spans two, since each holds one copy of it", () => {
        givenMedia("a");
        givenMedia("b");
        inGames("b");

        dupeRepo.upsertGroup({
            kind: "exact",
            members: [
                { mediaId: "a", distance: 0 },
                { mediaId: "b", distance: 0 },
            ],
        });

        expect(dupeRepo.countGroups({ rootIds: ["r1"] })).toBe(0);
        expect(dupeRepo.countGroups({ rootIds: ["r2"] })).toBe(0);
    });

    it("never offers another room's copy as the one that inherits", () => {
        for (const id of ["a", "b", "c"]) givenMedia(id);
        inGames("c");

        dupeRepo.upsertGroup({
            kind: "exact",
            members: ["a", "b", "c"].map((mediaId) => ({ mediaId, distance: 0 })),
        });

        expect(
            dupeRepo
                .activeCopies("a")
                .map((row) => row.mediaId)
                .sort()
        ).toEqual(["a", "b"]);
        expect(dupeRepo.activeSiblings("c")).toEqual([]);
    });
});
