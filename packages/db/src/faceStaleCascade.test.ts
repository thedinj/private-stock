import Database from "better-sqlite3";
import { beforeEach, describe, expect, it } from "vitest";

import { initializeDatabase } from "./init.js";

/**
 * A delete that clears a reference (`ON DELETE SET NULL`) marks the same performer or item stale
 * several times over (§5f "Only what changed"), and must not fail on the second.
 */

let db: Database.Database;

beforeEach(() => {
    db = new Database(":memory:");
    initializeDatabase(db);

    // Off while the rows go in, so each needs only the columns this reads.
    db.pragma("foreign_keys = OFF");
    db.exec(`
        INSERT INTO "User" ("id", "email", "displayName", "password", "updatedAt")
        VALUES ('ada', 'ada@example.test', 'Ada', 'x', CURRENT_TIMESTAMP);
        INSERT INTO "Tag" ("id", "domain", "kind", "name", "nameNorm", "updatedAt")
        VALUES ('jane', 'cellar', 'performer', 'Jane', 'jane', CURRENT_TIMESTAMP);
        INSERT INTO "TagBatch" ("id", "userId", "summary", "mediaCount")
        VALUES ('batch', 'ada', 's', 2);
        INSERT INTO "Media" ("id", "kind", "title", "updatedAt")
        VALUES ('m1', 'video', 'a', CURRENT_TIMESTAMP), ('m2', 'video', 'b', CURRENT_TIMESTAMP);
        INSERT INTO "MediaTag" ("id", "mediaId", "tagId", "createdById", "batchId")
        VALUES ('mt1', 'm1', 'jane', 'ada', 'batch'), ('mt2', 'm2', 'jane', 'ada', 'batch');
        INSERT INTO "Face" ("id", "mediaId", "vectorIndex", "x", "y", "w", "h", "eyes", "score",
                            "tagId")
        VALUES ('f1', 'm1', 0, 0, 0, 1, 1, 1, 1, 'jane'), ('f2', 'm1', 1, 0, 0, 1, 1, 1, 1, 'jane');
        DELETE FROM "FaceStale";
    `);
    db.pragma("foreign_keys = ON");
});

const stale = () => db.prepare(`SELECT "kind", "id" FROM "FaceStale" ORDER BY 1, 2`).all();

describe("deleting what several stale marks come from", () => {
    it("deletes a performer confirmed on more than one face", () => {
        db.exec(`DELETE FROM "Tag" WHERE "id" = 'jane'`);

        expect(db.prepare(`SELECT "id" FROM "Face" WHERE "tagId" IS NOT NULL`).all()).toEqual([]);
        expect(stale()).toEqual([
            { kind: "item", id: "m1" },
            { kind: "tag", id: "jane" },
        ]);
    });

    it.each(["User", "TagBatch"])("deletes a %s that tagged a performer on two items", (table) => {
        db.exec(`DELETE FROM "${table}"`);

        expect(stale()).toEqual([{ kind: "tag", id: "jane" }]);
    });
});
