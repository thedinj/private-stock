import Database from "better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { initializeDatabase } from "../init.js";

/**
 * One person, two tags (§5f): the pairs a run replaces, decisions held whichever way round,
 * Bring back, and a pair going with its tag.
 */

let db: Database.Database;

vi.mock("../db", async () => {
    const BetterSqlite3 = (await import("better-sqlite3")).default;
    const instance = new BetterSqlite3(":memory:");
    instance.pragma("foreign_keys = ON");

    return { db: instance, getDb: () => instance };
});

const repo = await import("./samePersonRepo.js");
const { db: sharedDb } = await import("../db.js");

const performer = (id: string, domain = "cellar") =>
    db
        .prepare(
            `INSERT INTO "Tag" ("id", "kind", "name", "nameNorm", "domain", "updatedAt")
             VALUES (?, 'performer', ?, ?, ?, CURRENT_TIMESTAMP)`
        )
        .run(id, id, id, domain);

const finding = (tagId: string, otherTagId: string, domain = "cellar") => ({
    tagId,
    otherTagId,
    domain,
    kind: "noOwnFace" as const,
    similarity: null,
    items: 2,
    outOf: 3,
});

beforeEach(() => {
    db = sharedDb as Database.Database;
    db.pragma("foreign_keys = OFF");
    for (const { name } of db
        .prepare(
            `SELECT "name" FROM sqlite_master WHERE "type" = 'table' AND "name" NOT LIKE 'sqlite_%'`
        )
        .all() as { name: string }[]) {
        if (!name.includes("_")) db.exec(`DROP TABLE IF EXISTS "${name}"`);
    }
    db.pragma("foreign_keys = ON");
    initializeDatabase(db);
    db.prepare(
        `INSERT INTO "User" ("id", "email", "displayName", "password", "updatedAt")
         VALUES ('admin', 'admin@example.com', 'Admin', 'x', CURRENT_TIMESTAMP)`
    ).run();
    for (const id of ["katie", "natty", "ann", "bea"]) performer(id);
    performer("zoe", "family");
    performer("yve", "family");
});

describe("what the detectors read", () => {
    it("gives each performer's names, aliases included, and none for a label", () => {
        db.prepare(
            `INSERT INTO "TagAlias" ("id", "tagId", "name", "nameNorm") VALUES ('x', 'katie', 'Kit', 'kit')`
        ).run();
        db.prepare(`UPDATE "Tag" SET "unnamed" = 1 WHERE "id" = 'natty'`).run();

        const names = new Map(
            repo.detectorInputs().performers.map((each) => [each.tagId, [...each.names].sort()])
        );

        expect(names.get("katie")).toEqual(["Kit", "katie"]);
        expect(names.get("natty")).toEqual([]);
    });
});

describe("pairs", () => {
    it("are replaced whole by a run, in its order, room by room", () => {
        repo.replacePairs([finding("ann", "bea")]);
        repo.replacePairs([finding("katie", "natty"), finding("zoe", "yve", "family")]);

        expect(repo.pairs("cellar").map((row) => [row.tagId, row.otherTagId])).toEqual([
            ["katie", "natty"],
        ]);
        expect(repo.pairs("family")).toHaveLength(1);
    });

    it("keep a decision whichever way round it was found, until brought back", () => {
        repo.replacePairs([finding("katie", "natty")]);
        repo.decide({
            tagId: "natty",
            otherTagId: "katie",
            state: "later",
            items: 2,
            userId: "admin",
        });

        // Found again the other way round, still decided.
        repo.replacePairs([finding("natty", "katie")]);
        expect(repo.pairs("cellar")[0]).toMatchObject({ state: "later", decidedItems: 2 });

        repo.decide({
            tagId: "katie",
            otherTagId: "natty",
            state: "different",
            items: 2,
            userId: "admin",
        });
        expect(repo.findPair("katie", "natty")?.state).toBe("different");

        repo.bringBack("katie", "natty");
        expect(repo.findPair("natty", "katie")?.state).toBeNull();
    });

    it("go with their tag, decision and all", () => {
        repo.replacePairs([finding("katie", "natty")]);
        repo.decide({
            tagId: "katie",
            otherTagId: "natty",
            state: "different",
            items: null,
            userId: "admin",
        });

        db.prepare(`DELETE FROM "Tag" WHERE "id" = 'katie'`).run();

        expect(repo.pairs("cellar")).toEqual([]);
        expect(db.prepare(`SELECT count(*) FROM "SamePersonDecision"`).pluck().get()).toBe(0);
    });
});
