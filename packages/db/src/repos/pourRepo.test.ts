import Database from "better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { initializeDatabase } from "../init.js";

/**
 * The pour's lenses (§14j), against a real database: which tags, pairings, recently named videos
 * and strangers each one finds to pour from.
 */

vi.mock("../db", async () => {
    const BetterSqlite3 = (await import("better-sqlite3")).default;
    const instance = new BetterSqlite3(":memory:");
    instance.pragma("foreign_keys = ON");

    return { db: instance, getDb: () => instance };
});

const pourRepo = await import("./pourRepo.js");
const { db: sharedDb } = await import("../db.js");

const db = sharedDb as unknown as Database.Database;
const ME = "u1";
const ROOTS = ["rc"];

const item = (id: string, rootId = "rc"): string => {
    db.prepare(
        `INSERT INTO "Media" ("id", "kind", "listable", "listRootId", "updatedAt")
         VALUES (?, 'video', 1, ?, CURRENT_TIMESTAMP)`
    ).run(id, rootId);

    return id;
};

const tag = (id: string, kind = "performer"): string => {
    db.prepare(
        `INSERT INTO "Tag" ("id", "kind", "name", "nameNorm", "updatedAt")
         VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)`
    ).run(id, kind, id, id);

    return id;
};

const tagged = (mediaId: string, tagId: string, extra: { foundBy?: string; at?: string } = {}) => {
    db.prepare(
        `INSERT INTO "MediaTag" ("id", "mediaId", "tagId", "foundBy", "createdAt")
         VALUES (?, ?, ?, ?, coalesce(?, CURRENT_TIMESTAMP))`
    ).run(`${mediaId}-${tagId}`, mediaId, tagId, extra.foundBy ?? null, extra.at ?? null);
};

const state = (
    mediaId: string,
    values: {
        rating?: number;
        favorite?: boolean;
        viewed?: string;
        favoritedAt?: string;
        hidden?: boolean;
    }
) => {
    db.prepare(
        `INSERT INTO "UserMedia" ("userId", "mediaId", "rating", "favorite", "favoritedAt",
                                  "lastViewedAt", "hidden", "updatedAt")
         VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`
    ).run(
        ME,
        mediaId,
        values.rating ?? null,
        values.favorite ? 1 : null,
        values.favoritedAt ?? null,
        values.viewed ?? null,
        values.hidden ? 1 : null
    );
};

const LONG_AGO = "2020-01-01 00:00:00";
const now = () => (db.prepare(`SELECT datetime('now')`).pluck().get() as string).replace("T", " ");

beforeEach(() => {
    db.pragma("foreign_keys = OFF");

    for (const name of db
        .prepare(
            `SELECT "name" FROM sqlite_master WHERE "type" = 'table' AND "name" NOT LIKE 'sqlite_%'`
        )
        .pluck()
        .all() as string[]) {
        db.exec(`DROP TABLE IF EXISTS "${name}"`);
    }

    db.pragma("foreign_keys = ON");
    initializeDatabase(db);
    db.exec(`
        INSERT INTO "User" ("id", "email", "displayName", "password", "updatedAt") VALUES
            ('u1', 'u1@example.test', 'U1', 'x', CURRENT_TIMESTAMP);
        INSERT INTO "MediaRoot" ("id", "path", "label", "enabled", "domain", "updatedAt") VALUES
            ('rc', '/media/c', 'C', 1, 'cellar', CURRENT_TIMESTAMP);
    `);
});

describe("loved, cold tags of a kind", () => {
    it("finds a source the same way it finds a performer", () => {
        tag("studio", "source");
        tag("pat");

        for (const id of ["a", "b", "c"]) {
            item(id);
            tagged(id, "studio");
            tagged(id, "pat");
        }

        state("a", { favorite: true, viewed: LONG_AGO });
        state("b", { rating: 5, viewed: LONG_AGO });

        expect(pourRepo.lovedColdTags(ME, ROOTS, 60, "source")).toEqual(["studio"]);
        expect(pourRepo.lovedColdTags(ME, ROOTS, 60, "performer")).toEqual(["pat"]);
        expect(pourRepo.lovedColdTags(ME, ROOTS, 60, "tag")).toEqual([]);
    });
});

describe("pairings", () => {
    beforeEach(() => {
        tag("loved");
        tag("costar");
        tag("seen");

        // Loved: two loved videos. With the co-star in two of them, never opened of theirs.
        for (const id of ["a", "b", "c"]) {
            item(id);
            tagged(id, "loved");
        }

        state("a", { favorite: true, viewed: LONG_AGO });
        state("b", { rating: 4, viewed: LONG_AGO });
        tagged("a", "costar");
        tagged("c", "costar");
        // Another, seen in both and opened twice: not barely seen.
        tagged("a", "seen");
        tagged("b", "seen");
    });

    it("pairs a loved performer with a co-star barely opened", () => {
        expect(pourRepo.pairings(ME, ROOTS)).toEqual([{ lovedId: "loved", coStarId: "costar" }]);
    });

    it("needs two videos shared", () => {
        db.exec(`DELETE FROM "MediaTag" WHERE "id" = 'c-costar'`);

        expect(pourRepo.pairings(ME, ROOTS)).toEqual([]);
    });
});

describe("lately loved performers", () => {
    it("finds a performer hearted in the fortnight, with another video to pour", () => {
        tag("new");
        tag("old");

        for (const id of ["a", "b", "c", "d"]) item(id);

        tagged("a", "new");
        tagged("b", "new");
        tagged("c", "old");
        tagged("d", "old");
        state("a", { favorite: true, favoritedAt: now() });
        state("c", { favorite: true, favoritedAt: LONG_AGO });

        expect(pourRepo.latelyLovedPerformers(ME, ROOTS, 14)).toEqual(["new"]);
    });
});

describe("newly named", () => {
    it("finds what a face or a read name tagged lately, and nothing typed or hidden", () => {
        tag("pat");

        for (const id of ["face", "typed", "old", "hidden", "elsewhere"]) item(id);

        db.prepare(
            `INSERT INTO "MediaRoot" ("id", "path", "label", "enabled", "domain", "updatedAt")
             VALUES ('rx', '/media/x', 'X', 1, 'cellar', CURRENT_TIMESTAMP)`
        ).run();
        db.prepare(`UPDATE "Media" SET "listRootId" = 'rx' WHERE "id" = 'elsewhere'`).run();

        tagged("face", "pat", { foundBy: "face" });
        tagged("typed", "pat");
        tagged("old", "pat", { foundBy: "onScreen", at: LONG_AGO });
        tagged("hidden", "pat", { foundBy: "filename" });
        tagged("elsewhere", "pat", { foundBy: "face" });
        state("hidden", { hidden: true });

        expect(pourRepo.newlyNamedIds(ME, ROOTS, 14, 50)).toEqual(["face"]);
    });
});

describe("strangers", () => {
    it("gathers each stranger's videos, at least as many as asked", () => {
        for (const id of ["a", "b", "c", "d"]) item(id);

        const appear = (id: string, mediaId: string, person: string) =>
            db
                .prepare(
                    `INSERT INTO "FaceAppearance" ("id", "mediaId", "faceCount", "bestFaceId",
                                                   "newPersonId")
                     VALUES (?, ?, 1, 'f', ?)`
                )
                .run(id, mediaId, person);

        appear("1", "a", "s1");
        appear("2", "b", "s1");
        appear("3", "c", "s1");
        appear("4", "a", "s2");

        expect(pourRepo.strangers(ME, ROOTS, 3)).toEqual([
            { newPersonId: "s1", mediaIds: ["a", "b", "c"] },
        ]);
    });
});
