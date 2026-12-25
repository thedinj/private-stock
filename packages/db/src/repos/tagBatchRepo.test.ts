import Database from "better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { initializeDatabase } from "../init.js";

/**
 * Bulk tagging and its undo (§5d).
 *
 * One claim carries the whole feature: **withdrawing a batch must not take away anything a
 * person typed.** Without it, bulk tagging is a one-way door and nobody should use it on a
 * library they care about. The mechanism is that an item already carrying the tag is skipped
 * by the unique index, so its row never joins the batch and the undo cannot reach it — which
 * is exactly the kind of guarantee that holds by accident until someone changes the INSERT.
 */

let db: Database.Database;

vi.mock("../db", async () => {
    const BetterSqlite3 = (await import("better-sqlite3")).default;
    const instance = new BetterSqlite3(":memory:");
    instance.pragma("foreign_keys = ON");

    return { db: instance, getDb: () => instance };
});

const tagBatchRepo = await import("./tagBatchRepo.js");
const tagRepo = await import("./tagRepo.js");
const { db: sharedDb } = await import("../db.js");

const USER = "bbbbbbbb-0000-4000-8000-000000000000";

const addMedia = (id: string): string => {
    db.prepare(
        `INSERT INTO "Media" ("id", "kind", "title", "updatedAt")
         VALUES (?, 'video', ?, CURRENT_TIMESTAMP)`
    ).run(id, id);

    return id;
};

const tagsOn = (mediaId: string): { tagId: string; batchId: string | null }[] =>
    db.prepare(`SELECT "tagId", "batchId" FROM "MediaTag" WHERE "mediaId" = ?`).all(mediaId) as {
        tagId: string;
        batchId: string | null;
    }[];

beforeEach(() => {
    db = sharedDb as Database.Database;
    db.pragma("foreign_keys = OFF");

    const virtualPrefixes = (
        db
            .prepare(
                `SELECT "name" FROM sqlite_master
                  WHERE "type" = 'table' AND "sql" LIKE 'CREATE VIRTUAL TABLE%'`
            )
            .all() as { name: string }[]
    ).map((row) => `${row.name}_`);

    for (const table of (
        db
            .prepare(
                `SELECT "name" FROM sqlite_master
                  WHERE "type" = 'table' AND "name" NOT LIKE 'sqlite_%'`
            )
            .all() as { name: string }[]
    ).filter((row) => !virtualPrefixes.some((prefix) => row.name.startsWith(prefix)))) {
        db.exec(`DROP TABLE IF EXISTS "${table.name}"`);
    }

    db.pragma("foreign_keys = ON");
    initializeDatabase(db);

    db.prepare(
        `INSERT INTO "User" ("id", "email", "displayName", "password", "scopes", "updatedAt")
         VALUES (?, 'a@b.c', 'Curator', 'x', '', CURRENT_TIMESTAMP)`
    ).run(USER);
});

describe("applying a batch", () => {
    it("tags every item and reports how many rows it wrote", () => {
        const ids = ["a", "b", "c"].map(addMedia);
        const tagId = tagRepo.ensureTag("cellar", "performer", "Jane Doe", null, USER);

        const result = tagBatchRepo.apply({
            userId: USER,
            summary: "Tagged 3 items",
            mediaIds: ids,
            tagIds: [tagId],
        });

        expect(result.assigned).toBe(3);
        expect(tagsOn("a")).toEqual([{ tagId, batchId: result.batchId }]);
    });

    it("writes one row per item per tag", () => {
        const ids = ["a", "b"].map(addMedia);
        const tagIds = ["Jane Doe", "John Roe"].map((name) =>
            tagRepo.ensureTag("cellar", "performer", name, null, USER)
        );

        expect(
            tagBatchRepo.apply({
                userId: USER,
                summary: "Tagged 2 items",
                mediaIds: ids,
                tagIds,
            }).assigned
        ).toBe(4);
    });
});

describe("what found the names (§14i)", () => {
    const foundOn = (mediaId: string): (string | null)[] =>
        (
            db.prepare(`SELECT "foundBy" FROM "MediaTag" WHERE "mediaId" = ?`).all(mediaId) as {
                foundBy: string | null;
            }[]
        ).map((row) => row.foundBy);

    const mention = (mediaId: string, tagId: string, field: string): void => {
        db.prepare(`INSERT INTO "MediaMention" ("mediaId", "tagId", "field") VALUES (?, ?, ?)`).run(
            mediaId,
            tagId,
            field
        );
    };

    it("settles a name from the items' text per item, by the field that gave it", () => {
        const ids = ["inName", "onScreen", "both", "neither"].map(addMedia);
        const jane = tagRepo.ensureTag("cellar", "performer", "Jane Doe", null, USER);

        mention("inName", jane, "filename");
        mention("onScreen", jane, "screen");
        mention("both", jane, "screen");
        mention("both", jane, "title");

        tagBatchRepo.apply({
            userId: USER,
            summary: "Tagged 4 items",
            mediaIds: ids,
            tagIds: [jane],
            foundBy: "text",
        });

        expect(foundOn("inName")).toEqual(["filename"]);
        expect(foundOn("onScreen")).toEqual(["onScreen"]);
        expect(foundOn("both")).toEqual(["filename"]);
        // Its text does not name them: the person brought the name.
        expect(foundOn("neither")).toEqual([null]);
    });

    it("says what a confirmation found, and nothing for a tagger's own rows or a typed name", () => {
        const [a, b, c] = ["a", "b", "c"].map(addMedia);
        const jane = tagRepo.ensureTag("cellar", "performer", "Jane Doe", null, USER);
        const one = (mediaId: string, extra: object): void => {
            tagBatchRepo.applyAssignments({
                userId: USER,
                summary: "s",
                assignments: [{ mediaId, tagId: jane }],
                ...extra,
            });
        };

        one(a!, { foundBy: "face" });
        one(b!, { foundBy: "face", source: "ai" });
        one(c!, {});

        expect(foundOn(a!)).toEqual(["face"]);
        expect(foundOn(b!)).toEqual([null]);
        expect(foundOn(c!)).toEqual([null]);
    });

    it("settles it the same way for a selection tagged one item at a time", () => {
        const id = addMedia("one");
        const jane = tagRepo.ensureTag("cellar", "performer", "Jane Doe", null, USER);

        mention(id, jane, "screen");
        tagRepo.assign({
            mediaId: id,
            tagId: jane,
            userId: null,
            createdById: USER,
            foundBy: "text",
        });

        expect(foundOn(id)).toEqual(["onScreen"]);
    });
});

describe("undo", () => {
    /**
     * The claim the feature rests on.
     *
     * A person tags one item by hand; a careless bulk apply later covers the same item; the
     * bulk apply is withdrawn. The hand-applied tag must still be there — it was never part
     * of the batch, because the unique index refused the duplicate.
     */
    it("leaves a hand-applied tag alone when the same tag was later applied in bulk", () => {
        addMedia("a");
        const tagId = tagRepo.ensureTag("cellar", "performer", "Jane Doe", null, USER);

        tagRepo.assign({ mediaId: "a", tagId, source: "user" });

        const { batchId, assigned } = tagBatchRepo.apply({
            userId: USER,
            summary: "Tagged 1 item",
            mediaIds: ["a"],
            tagIds: [tagId],
        });

        // The duplicate was ignored, so nothing joined the batch.
        expect(assigned).toBe(0);

        tagBatchRepo.undo(batchId);

        expect(tagsOn("a")).toEqual([{ tagId, batchId: null }]);
    });

    it("removes exactly the rows the batch wrote, and nothing from another batch", () => {
        ["a", "b"].forEach(addMedia);
        const first = tagRepo.ensureTag("cellar", "performer", "Jane Doe", null, USER);
        const second = tagRepo.ensureTag("cellar", "studio", "Acme", null, USER);

        const one = tagBatchRepo.apply({
            userId: USER,
            summary: "One",
            mediaIds: ["a", "b"],
            tagIds: [first],
        });
        tagBatchRepo.apply({
            userId: USER,
            summary: "Two",
            mediaIds: ["a", "b"],
            tagIds: [second],
        });

        expect(tagBatchRepo.undo(one.batchId)).toBe(2);
        expect(tagsOn("a").map((row) => row.tagId)).toEqual([second]);
    });

    it("takes back a tag it was the only use of, and keeps one still used elsewhere", () => {
        ["a", "b"].forEach(addMedia);
        const typo = tagRepo.ensureTag("cellar", "performer", "Jnae Doe", null, USER);
        const used = tagRepo.ensureTag("cellar", "performer", "Jane Doe", null, USER);

        tagRepo.assign({ mediaId: "b", tagId: used, source: "user" });

        const { batchId } = tagBatchRepo.apply({
            userId: USER,
            summary: "Tagged 1 item",
            mediaIds: ["a"],
            tagIds: [typo, used],
        });

        tagBatchRepo.undo(batchId);

        expect(tagRepo.findById(typo)).toBeUndefined();
        expect(tagRepo.findById(used)).toBeDefined();
    });

    /**
     * The record outlives the rows.
     *
     * After an undo there is nothing left to describe what happened, and "you tagged four
     * thousand items and then changed your mind" is what somebody needs to see before
     * trusting the feature a second time.
     */
    it("keeps the batch record and marks when it was withdrawn", () => {
        addMedia("a");
        const tagId = tagRepo.ensureTag("cellar", "performer", "Jane Doe", null, USER);

        const { batchId } = tagBatchRepo.apply({
            userId: USER,
            summary: "Tagged 1 item performer: Jane Doe",
            mediaIds: ["a"],
            tagIds: [tagId],
        });

        tagBatchRepo.undo(batchId);

        const batch = tagBatchRepo.findById(batchId, USER, "cellar");

        expect(batch?.summary).toBe("Tagged 1 item performer: Jane Doe");
        expect(batch?.mediaCount).toBe(1);
        expect(batch?.undoneAt).not.toBeNull();
    });

    it("collects the affected items before they are deleted", () => {
        ["a", "b"].forEach(addMedia);
        const tagId = tagRepo.ensureTag("cellar", "performer", "Jane Doe", null, USER);

        const { batchId } = tagBatchRepo.apply({
            userId: USER,
            summary: "Tagged 2 items",
            mediaIds: ["a", "b"],
            tagIds: [tagId],
        });

        expect(tagBatchRepo.affectedMediaIds(batchId).sort()).toEqual(["a", "b"]);

        tagBatchRepo.undo(batchId);

        // Which is why the service reads them first — afterwards there is nothing to reindex.
        expect(tagBatchRepo.affectedMediaIds(batchId)).toEqual([]);
    });

    /**
     * A tag deleted afterwards takes its assignments with it, by cascade.
     *
     * The batch is then a record of something that can no longer be undone, which is honest:
     * the rows are already gone, and the summary still says what was done.
     */
    it("survives the tag itself being deleted", () => {
        addMedia("a");
        const tagId = tagRepo.ensureTag("cellar", "performer", "Jane Doe", null, USER);

        const { batchId } = tagBatchRepo.apply({
            userId: USER,
            summary: "Tagged 1 item",
            mediaIds: ["a"],
            tagIds: [tagId],
        });

        tagRepo.removeTag(tagId);

        expect(tagBatchRepo.findById(batchId, USER, "cellar")).toBeDefined();
        expect(tagBatchRepo.undo(batchId)).toBe(0);
    });
});

describe("ownership", () => {
    it("does not return another account's batch", () => {
        addMedia("a");
        const tagId = tagRepo.ensureTag("cellar", "performer", "Jane Doe", null, USER);

        const { batchId } = tagBatchRepo.apply({
            userId: USER,
            summary: "Tagged 1 item",
            mediaIds: ["a"],
            tagIds: [tagId],
        });

        expect(tagBatchRepo.findById(batchId, "someone-else", "cellar")).toBeUndefined();
        expect(tagBatchRepo.listForUser("someone-else", "cellar", 10)).toEqual([]);
    });
});

/**
 * One batch may hold the library's tags and the writer's own (§6 "One keyword box"), its summary
 * naming both, so an administrator is shown only those with nothing private in them.
 */
describe("a batch of both kinds", () => {
    const batchOf = (tagIds: string[]) =>
        tagBatchRepo.apply({ userId: USER, summary: "Tagged", mediaIds: ["a"], tagIds }).batchId;

    it("applies each tag to its own audience, and never somebody else's", () => {
        addMedia("a");
        const shared = tagRepo.ensureTag("cellar", "tag", "beach", null, USER);
        const mine = tagRepo.ensureTag("cellar", "tag", "to cut", USER, USER);

        db.prepare(
            `INSERT INTO "User" ("id", "email", "displayName", "password", "scopes", "updatedAt")
             VALUES ('other', 'o@b.c', 'Other', 'x', '', CURRENT_TIMESTAMP)`
        ).run();
        const theirs = tagRepo.ensureTag("cellar", "tag", "gifts", "other", "other");

        batchOf([shared, mine, theirs]);

        expect(
            db.prepare(`SELECT "tagId", "userId" FROM "MediaTag" ORDER BY "userId"`).all()
        ).toEqual([
            { tagId: shared, userId: null },
            { tagId: mine, userId: USER },
        ]);
    });

    it("is its writer's alone once it holds a private tag", () => {
        addMedia("a");
        const shared = tagRepo.ensureTag("cellar", "tag", "beach", null, USER);
        const mine = tagRepo.ensureTag("cellar", "tag", "to cut", USER, USER);
        const mixed = batchOf([shared, mine]);

        expect(tagBatchRepo.listForUser("someone-else", "cellar", 10, true)).toEqual([]);
        expect(tagBatchRepo.listForUser(USER, "cellar", 10).map((batch) => batch.id)).toEqual([
            mixed,
        ]);
    });
});

/** A batch is of the room its tags are in (§21), and only that room's undo list offers it. */
describe("rooms", () => {
    it("files a batch in its tags' room, even one that wrote nothing", () => {
        addMedia("a");
        const games = tagRepo.ensureTag("games", "performer", "Player One", null, USER);

        const { batchId } = tagBatchRepo.apply({
            userId: USER,
            summary: "Tagged 1 item",
            mediaIds: ["a"],
            tagIds: [games],
        });
        const { batchId: empty } = tagBatchRepo.apply({
            userId: USER,
            summary: "Tagged 0 items",
            mediaIds: [],
            tagIds: [games],
        });

        expect(tagBatchRepo.findById(batchId, USER, "games")?.domain).toBe("games");
        expect(tagBatchRepo.findById(empty, USER, "games")?.domain).toBe("games");
        expect(tagBatchRepo.findById(batchId, USER, "cellar")).toBeUndefined();
        expect(tagBatchRepo.listForUser(USER, "cellar", 10)).toEqual([]);
        expect(tagBatchRepo.listForUser(USER, "games", 10)).toHaveLength(2);
    });
});
