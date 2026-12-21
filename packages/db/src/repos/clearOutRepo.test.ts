import Database from "better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { initializeDatabase } from "../init.js";

/**
 * Clearing out's reads (§10j): the pile and its switches, the Library's filter over it, and a
 * performer's items for the nuke.
 */

let db: Database.Database;

vi.mock("../db", async () => {
    const BetterSqlite3 = (await import("better-sqlite3")).default;
    const instance = new BetterSqlite3(":memory:");
    instance.pragma("foreign_keys = ON");

    return { db: instance, getDb: () => instance };
});

const clearOutRepo = await import("./clearOutRepo.js");
const mediaRepo = await import("./mediaRepo.js");
const { clearOutFilterOf, mediaQuerySchema } = await import("@private-stock/core");
const { db: sharedDb } = await import("../db.js");

const ON = { favPerformer: true, clips: true, keywords: true };
const OFF = { favPerformer: false, clips: false, keywords: false };
const ROOTS = ["rw", "ro"];

const item = (
    id: string,
    {
        root = "rw",
        size = 100,
        width = 1920,
        height = 1080,
        kind = "video",
    }: { root?: string; size?: number; width?: number; height?: number; kind?: string } = {}
): string => {
    db.prepare(
        `INSERT INTO "Media" ("id", "kind", "listRootId", "listable", "listSize", "listRelPath",
                              "width", "height", "updatedAt")
         VALUES (?, ?, ?, 1, ?, ?, ?, ?, CURRENT_TIMESTAMP)`
    ).run(id, kind, root, size, `${id}.mp4`, width, height);

    return id;
};

const rate = (userId: string, mediaId: string, rating: number | null, favorite = false): void => {
    db.prepare(
        `INSERT INTO "UserMedia" ("userId", "mediaId", "rating", "favorite", "updatedAt")
         VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)`
    ).run(userId, mediaId, rating, favorite ? 1 : null);
};

const performer = (tagId: string, ...mediaIds: string[]): void => {
    db.prepare(
        `INSERT OR IGNORE INTO "Tag" ("id", "kind", "name", "nameNorm", "domain", "updatedAt")
         VALUES (?, 'performer', ?, ?, 'cellar', CURRENT_TIMESTAMP)`
    ).run(tagId, tagId, tagId);

    for (const mediaId of mediaIds) {
        db.prepare(`INSERT INTO "MediaTag" ("id", "mediaId", "tagId") VALUES (?, ?, ?)`).run(
            `${tagId}-${mediaId}`,
            mediaId,
            tagId
        );
    }
};

/** A public keyword on the item, or one of `owner`'s private keywords on their own tagging. */
const keyword = (mediaId: string, owner: string | null = null): void => {
    const tagId = owner ? `k-${owner}` : "k-public";

    db.prepare(
        `INSERT OR IGNORE INTO "Tag" ("id", "kind", "name", "nameNorm", "domain", "ownerId", "updatedAt")
         VALUES (?, 'tag', ?, ?, 'cellar', ?, CURRENT_TIMESTAMP)`
    ).run(tagId, tagId, tagId, owner);
    db.prepare(
        `INSERT INTO "MediaTag" ("id", "mediaId", "tagId", "userId") VALUES (?, ?, ?, ?)`
    ).run(`${tagId}-${mediaId}`, mediaId, tagId, owner);
};

const ids = (rows: { id: string }[]): string[] => rows.map((row) => row.id).sort();

beforeEach(() => {
    db = sharedDb as unknown as Database.Database;
    initializeDatabase(db);
    db.exec(`
        DELETE FROM "PlaylistItem"; DELETE FROM "Playlist"; DELETE FROM "Clip"; DELETE FROM "UserTag";
        DELETE FROM "MediaTag"; DELETE FROM "Tag"; DELETE FROM "UserMedia"; DELETE FROM "Media";
        DELETE FROM "MediaRoot"; DELETE FROM "User";
        INSERT INTO "User" ("id", "email", "displayName", "password", "updatedAt") VALUES
            ('u1', 'u1@example.test', 'U1', 'x', CURRENT_TIMESTAMP),
            ('u2', 'u2@example.test', 'U2', 'x', CURRENT_TIMESTAMP);
        INSERT INTO "MediaRoot" ("id", "path", "label", "enabled", "writable", "domain", "updatedAt")
        VALUES ('rw', '/media/w', 'W', 1, 1, 'cellar', CURRENT_TIMESTAMP),
               ('ro', '/media/r', 'R', 1, NULL, 'cellar', CURRENT_TIMESTAMP);
    `);
});

describe("the pile", () => {
    it("holds only what you rated 2★ or lower, never what is unrated or rated higher", () => {
        rate("u1", item("thin"), 2);
        rate("u1", item("corked"), 1);
        rate("u1", item("fine"), 3);
        item("unrated");
        rate("u2", item("theirs"), 1);

        expect(ids(clearOutRepo.pileGoesAfter("u1", ROOTS, ON, null, 50))).toEqual([
            "corked",
            "thin",
        ]);
    });

    it("leaves out a read-only library and your favourites", () => {
        rate("u1", item("locked", { root: "ro" }), 1);
        rate("u1", item("loved"), 2, true);

        expect(clearOutRepo.pileSummary("u1", ROOTS, ON).goes).toBe(0);
    });

    it("keeps an item someone else rated 3★+ or favourited, whatever the switches", () => {
        rate("u1", item("a"), 2);
        rate("u2", "a", 4);
        rate("u1", item("b"), 2);
        rate("u2", "b", null, true);

        const summary = clearOutRepo.pileSummary("u1", ROOTS, OFF);
        expect(summary.goes).toBe(0);
        expect(summary.keptAlways).toBe(2);
    });

    it("always keeps what is in a playlist, even yours, or has someone else's keyword", () => {
        rate("u1", item("listed"), 2);
        db.prepare(
            `INSERT INTO "Playlist" ("id", "ownerId", "name", "updatedAt")
             VALUES ('pl', 'u1', 'Mine', CURRENT_TIMESTAMP)`
        ).run();
        db.prepare(
            `INSERT INTO "PlaylistItem" ("id", "playlistId", "mediaId", "position")
             VALUES ('pi', 'pl', 'listed', 0)`
        ).run();
        rate("u1", item("theirs"), 2);
        keyword("theirs", "u2");
        rate("u1", item("plain"), 2);

        const summary = clearOutRepo.pileSummary("u1", ROOTS, OFF);
        expect(summary).toMatchObject({ goes: 1, keptAlways: 2, keptKeywords: 0 });
        expect(ids(clearOutRepo.pileGoesAfter("u1", ROOTS, OFF, null, 50))).toEqual(["plain"]);
    });

    it("counts what each switch keeps, and lets it go when the switch is off", () => {
        rate("u1", item("faved", { size: 10 }), 2);
        performer("p1", "faved");
        db.prepare(
            `INSERT INTO "UserTag" ("userId", "tagId", "favorite", "updatedAt")
             VALUES ('u1', 'p1', 1, CURRENT_TIMESTAMP)`
        ).run();
        rate("u1", item("clipped", { size: 20 }), 2);
        db.prepare(
            `INSERT INTO "Clip" ("id", "mediaId", "startMs", "endMs", "updatedAt")
             VALUES ('c1', 'clipped', 0, 1000, CURRENT_TIMESTAMP)`
        ).run();

        expect(clearOutRepo.pileSummary("u1", ROOTS, ON)).toMatchObject({
            goes: 0,
            keptFavPerformer: 1,
            keptClips: 1,
        });
        expect(clearOutRepo.pileSummary("u1", ROOTS, OFF)).toMatchObject({
            goes: 2,
            goesBytes: 30,
        });
    });

    it("keeps an item with a keyword, public or yours, unless the switch is off", () => {
        rate("u1", item("public"), 2);
        keyword("public");
        rate("u1", item("mine"), 2);
        keyword("mine", "u1");
        rate("u1", item("plain"), 2);

        expect(clearOutRepo.pileSummary("u1", ROOTS, ON)).toMatchObject({
            goes: 1,
            keptKeywords: 2,
        });
        expect(ids(clearOutRepo.pileGoesAfter("u1", ROOTS, ON, null, 50))).toEqual(["plain"]);
        expect(clearOutRepo.pileSummary("u1", ROOTS, { ...ON, keywords: false }).goes).toBe(3);
    });

    it("walks a send in id order after the cursor", () => {
        for (const id of ["a", "b", "c"]) rate("u1", item(id), 2);

        expect(ids(clearOutRepo.pileGoesAfter("u1", ROOTS, ON, "a", 50))).toEqual(["b", "c"]);
    });
});

describe("the pile's video bytes (§14i)", () => {
    it("sums the videos a send would take, not the photos or what is kept", () => {
        rate("u1", item("goes", { size: 100 }), 2);
        rate("u1", item("photo", { size: 7, kind: "image" }), 1);
        rate("u1", item("described", { size: 50 }), 2);
        keyword("described");

        expect(clearOutRepo.pileVideoBytes("u1", ROOTS, ON)).toBe(100);
        expect(clearOutRepo.pileVideoBytes("u1", ROOTS, OFF)).toBe(150);
    });
});

describe("the low-resolution pile", () => {
    it("counts unrated videos under 480, rated ones having left it", () => {
        item("tiny", { width: 640, height: 360 });
        rate("u1", item("judged", { width: 640, height: 360 }), 2);
        item("fine", { width: 854, height: 480 });

        expect(clearOutRepo.lowResUnrated("u1", ROOTS).count).toBe(1);
    });
});

describe("the Library's Clearing out filter (§10j)", () => {
    it("holds exactly what a send would take, for every setting of the switches", () => {
        rate("u1", item("plain"), 2);
        rate("u1", item("faved"), 1);
        performer("p1", "faved");
        db.prepare(
            `INSERT INTO "UserTag" ("userId", "tagId", "favorite", "updatedAt")
             VALUES ('u1', 'p1', 1, CURRENT_TIMESTAMP)`
        ).run();
        rate("u1", item("clipped"), 2);
        db.prepare(
            `INSERT INTO "Clip" ("id", "mediaId", "startMs", "endMs", "updatedAt")
             VALUES ('c1', 'clipped', 0, 1000, CURRENT_TIMESTAMP)`
        ).run();
        rate("u1", item("described"), 2);
        keyword("described");
        rate("u1", item("kept"), 2);
        rate("u2", "kept", 5);
        rate("u1", item("locked", { root: "ro" }), 1);
        rate("u1", item("fine"), 3);

        const settings = [true, false].flatMap((favPerformer) =>
            [true, false].flatMap((clips) =>
                [true, false].map((keywords) => ({ favPerformer, clips, keywords }))
            )
        );

        for (const switches of settings) {
            const query = mediaQuerySchema.parse({
                clearOut: clearOutFilterOf(switches),
                limit: 100,
            });
            const shown = mediaRepo.listMedia(query, "u1", ROOTS).rows;

            expect(ids(shown)).toEqual(
                ids(clearOutRepo.pileGoesAfter("u1", ROOTS, switches, null, 100))
            );
            expect(mediaRepo.countMedia(query, "u1", ROOTS)).toBe(shown.length);
        }

        const shownWith = (switches: typeof ON): string[] =>
            ids(
                mediaRepo.listMedia(
                    mediaQuerySchema.parse({ clearOut: clearOutFilterOf(switches), limit: 100 }),
                    "u1",
                    ROOTS
                ).rows
            );

        expect(shownWith(ON)).toEqual(["plain"]);
        expect(shownWith(OFF)).toEqual(["clipped", "described", "faved", "plain"]);
    });
});

describe("a performer's items for the nuke", () => {
    it("marks what is shared, seen and someone else's to keep", () => {
        performer("p1", item("solo"), item("duo"), item("kept"), item("described"));
        performer("p2", "duo");
        keyword("described");
        rate("u1", "solo", 2);
        rate("u2", "kept", 5);
        db.prepare(
            `INSERT INTO "Clip" ("id", "mediaId", "startMs", "endMs", "updatedAt")
             VALUES ('c1', 'kept', 0, 1000, CURRENT_TIMESTAMP)`
        ).run();

        const rows = Object.fromEntries(
            clearOutRepo.performerItems("p1", "u1", ROOTS).map((row) => [row.id, row])
        );
        expect(rows.solo).toMatchObject({
            shared: 0,
            seen: 1,
            alwaysKeep: 0,
            hasClip: 0,
            hasKeyword: 0,
        });
        expect(rows.described).toMatchObject({ alwaysKeep: 0, hasKeyword: 1 });
        expect(rows.duo).toMatchObject({ shared: 1, seen: 0 });
        expect(rows.kept).toMatchObject({ alwaysKeep: 1, hasClip: 1 });
    });
});
