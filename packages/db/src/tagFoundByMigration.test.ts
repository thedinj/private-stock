import Database from "better-sqlite3";
import { beforeEach, describe, expect, it } from "vitest";

import { initializeDatabase } from "./init.js";
import { down, up } from "./migrations/20261209_120000_tag_found_by.js";

/**
 * What found a confirmed name, filled in once from what the database already links (§14i). The
 * data is the whole migration, so it runs against a real database -- foreign keys off, so a row
 * needs only the columns the backfill reads.
 */

let db: Database.Database;

const batch = (id: string, summary = "s"): void => {
    db.prepare(
        `INSERT INTO "TagBatch" ("id", "userId", "summary", "mediaCount") VALUES (?, 'u1', ?, 1)`
    ).run(id, summary);
};

const tag = (mediaId: string, tagId: string, batchId: string | null, source = "user"): void => {
    db.prepare(
        `INSERT INTO "MediaTag" ("id", "mediaId", "tagId", "source", "batchId")
         VALUES (?, ?, ?, ?, ?)`
    ).run(`${mediaId}-${tagId}`, mediaId, tagId, source, batchId);
};

const decided = (batchId: string): void => {
    db.prepare(
        `INSERT INTO "FaceDecision" ("id", "actor", "verdict", "surface", "tagBatchId")
         VALUES (?, 'user', 'is', 'review', ?)`
    ).run(`d-${batchId}`, batchId);
};

const face = (mediaId: string, tagId: string): void => {
    db.prepare(
        `INSERT INTO "Face" ("id", "mediaId", "vectorIndex", "x", "y", "w", "h", "eyes", "score",
                             "tagId")
         VALUES (?, ?, 0, 0, 0, 1, 1, 1, 1, ?)`
    ).run(`f-${mediaId}`, mediaId, tagId);
};

const mention = (mediaId: string, tagId: string, field: string): void => {
    db.prepare(`INSERT INTO "MediaMention" ("mediaId", "tagId", "field") VALUES (?, ?, ?)`).run(
        mediaId,
        tagId,
        field
    );
};

const foundBy = (mediaId: string, tagId: string): string | null =>
    (
        db
            .prepare(`SELECT "foundBy" FROM "MediaTag" WHERE "mediaId" = ? AND "tagId" = ?`)
            .get(mediaId, tagId) as { foundBy: string | null }
    ).foundBy;

beforeEach(() => {
    db = new Database(":memory:");
    initializeDatabase(db);
    db.pragma("foreign_keys = OFF");
});

describe("what found a confirmed name, filled in", () => {
    it("credits a face decision's batch to the face, or to the text that named them", () => {
        batch("b-face");
        decided("b-face");
        tag("m1", "jane", "b-face");
        face("m1", "jane");

        // "People in this item" adding a name its text gives goes through the same log.
        batch("b-named");
        decided("b-named");
        tag("m2", "jane", "b-named");
        mention("m2", "jane", "screen");

        up(db);

        expect(foundBy("m1", "jane")).toBe("face");
        expect(foundBy("m2", "jane")).toBe("onScreen");
    });

    it("credits an accepted OCR match to the screen, and old face batches by their words", () => {
        batch("b-ocr");
        db.prepare(
            `INSERT INTO "OcrTagMatch" ("id", "textNorm", "tagId", "kind", "matchedText", "score",
                                        "batchId")
             VALUES ('o1', 'jane', 'jane', 'exact', 'JANE', 1, 'b-ocr')`
        ).run();
        tag("m1", "jane", "b-ocr");

        batch("b-group", "Jane on 3 items, from a face group in Review › Faces");
        tag("m2", "jane", "b-group");

        up(db);

        expect(foundBy("m1", "jane")).toBe("onScreen");
        expect(foundBy("m2", "jane")).toBe("face");
    });

    it("leaves what nothing links as typed, and a tagger's own rows alone", () => {
        batch("b-bulk", "Tagged 4 items performer: Jane");
        tag("m1", "jane", "b-bulk");
        tag("m2", "jane", null);

        batch("b-auto");
        decided("b-auto");
        tag("m3", "jane", "b-auto", "ai");

        up(db);

        expect(foundBy("m1", "jane")).toBeNull();
        expect(foundBy("m2", "jane")).toBeNull();
        expect(foundBy("m3", "jane")).toBeNull();
    });

    it("goes down and up again", () => {
        up(db);
        down(db);

        const columns = (): string[] =>
            (
                db.prepare(`SELECT "name" FROM pragma_table_info('MediaTag')`).all() as {
                    name: string;
                }[]
            ).map((row) => row.name);

        expect(columns()).not.toContain("foundBy");

        up(db);
        up(db);

        expect(columns()).toContain("foundBy");
    });
});
