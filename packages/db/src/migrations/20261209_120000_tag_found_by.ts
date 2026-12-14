import type { Database } from "better-sqlite3";

/**
 * What found the name a person confirmed (§14i "Where names come from"): `MediaTag."foundBy"`.
 *
 * `"source"` is `'user'` for every tag a person's press wrote, and most presses agree with a
 * suggestion -- so "Where names come from" put 65% of the production library under "by hand"
 * when about a third was. The writers say it from now on; this fills it in once for what came
 * before, from what the database already links:
 *
 * - a batch a face decision made: the face, unless no face on the item was named as them and its
 *   text names them -- "People in this item" adds a name read from the text through the same
 *   decision log;
 * - a batch an accepted OCR match made: the name on screen;
 * - a face batch from before the decision log (2026-10-10), by the words its summary was written
 *   in, which the code wrote and never changed.
 *
 * What cannot be recovered stays NULL, "by hand": a bulk tag a "Find untagged" offered was
 * recorded exactly like one typed.
 */
const has = (db: Database): boolean =>
    (
        db.prepare(`SELECT "name" FROM pragma_table_info('MediaTag')`).all() as { name: string }[]
    ).some((row) => row.name === "foundBy");

const IN_TEXT = `CASE WHEN EXISTS (SELECT 1 FROM "MediaMention" fm
                        WHERE fm."mediaId" = "MediaTag"."mediaId" AND fm."tagId" = "MediaTag"."tagId"
                          AND fm."field" IN ('filename', 'title', 'metadata')) THEN 'filename'
          WHEN EXISTS (SELECT 1 FROM "MediaMention" fm
                        WHERE fm."mediaId" = "MediaTag"."mediaId" AND fm."tagId" = "MediaTag"."tagId"
                          AND fm."field" = 'screen') THEN 'onScreen' END`;

export function up(db: Database): void {
    if (!has(db)) {
        db.exec(`ALTER TABLE "MediaTag" ADD COLUMN "foundBy" TEXT
                     CHECK("foundBy" IS NULL OR "foundBy" IN ('face', 'onScreen', 'filename'));`);
    }

    db.exec(`
        UPDATE "MediaTag"
           SET "foundBy" = CASE
                   WHEN EXISTS (SELECT 1 FROM "Face" f
                                 WHERE f."mediaId" = "MediaTag"."mediaId"
                                   AND f."tagId" = "MediaTag"."tagId") THEN 'face'
                   ELSE coalesce(${IN_TEXT}, 'face') END
         WHERE "source" = 'user' AND "foundBy" IS NULL
           AND "batchId" IN (SELECT "tagBatchId" FROM "FaceDecision"
                              WHERE "tagBatchId" IS NOT NULL);

        UPDATE "MediaTag" SET "foundBy" = 'onScreen'
         WHERE "source" = 'user' AND "foundBy" IS NULL
           AND "batchId" IN (SELECT "batchId" FROM "OcrTagMatch" WHERE "batchId" IS NOT NULL);

        UPDATE "MediaTag" SET "foundBy" = 'face'
         WHERE "source" = 'user' AND "foundBy" IS NULL
           AND "batchId" IN (SELECT "id" FROM "TagBatch"
                              WHERE "summary" LIKE '%, from a face group in %'
                                 OR "summary" LIKE '%, from Suggestions'
                                 OR "summary" LIKE '%, from New people'
                                 OR "summary" LIKE '%, from Who is this?'
                                 OR "summary" LIKE '%, checked in "Would tag"');
    `);
}

export function down(db: Database): void {
    // The pour's index on it (20261214), where a schema built whole is being taken down.
    db.exec(`DROP INDEX IF EXISTS "idx_MediaTag_foundBy";`);

    if (has(db)) db.exec(`ALTER TABLE "MediaTag" DROP COLUMN "foundBy";`);
}
