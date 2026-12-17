import type { Database } from "better-sqlite3";

/**
 * Which OCR accept made a correction (§5d "A misreading is corrected, not aliased"):
 * `MediaText.correctedByBatchId`.
 *
 * Accepting a near match rewrites the string on every item that shows it. Undoing the accept took
 * its tags back and left the rewritten text, because nothing said which corrections were the
 * accept's: `lyrafae` stayed "Pyra Fae" on six items after the Lyra Fae tags were sorted out
 * (2026-12-16). With the link an undo restores exactly what it rewrote.
 *
 * **Backfilled from the history.** An accept writes its corrections and its batch in one
 * transaction, as the same person, and the batch's summary quotes the corrected string; so a row
 * corrected in the same second, by the same person, to the string a batch names is that batch's
 * correction. A row edited by hand since has another time or text and stays unlinked, which is
 * right: it is that person's correction now.
 *
 * Idempotent: a database built by `init.ts` already has the column. The definition is written out
 * exactly as `init.ts` writes it, because the drift test compares the stored SQL.
 */
const DEFINITION = `"correctedByBatchId" TEXT REFERENCES "TagBatch" ("id") ON DELETE SET NULL`;

const hasColumn = (db: Database): boolean =>
    db
        .prepare(`SELECT 1 FROM pragma_table_info('MediaText') WHERE "name" = 'correctedByBatchId'`)
        .get() !== undefined;

export function up(db: Database): void {
    if (!hasColumn(db)) {
        db.exec(`ALTER TABLE "MediaText" ADD COLUMN ${DEFINITION};`);
    }

    db.exec(`
        CREATE INDEX IF NOT EXISTS "idx_MediaText_correctedBy"
            ON "MediaText" ("correctedByBatchId") WHERE "correctedByBatchId" IS NOT NULL;

        UPDATE "MediaText"
           SET "correctedByBatchId" = (
               SELECT b."id" FROM "TagBatch" b
                WHERE b."userId" = "MediaText"."reviewedByUserId"
                  AND b."createdAt" = "MediaText"."reviewedAt"
                  AND instr(b."summary", 'from OCR "' || "MediaText"."text" || '"') > 0
                ORDER BY b."id"
                LIMIT 1
           )
         WHERE "reviewState" = 'edited' AND "originalText" IS NOT NULL
           AND "correctedByBatchId" IS NULL;
    `);
}

export function down(db: Database): void {
    db.exec(`DROP INDEX IF EXISTS "idx_MediaText_correctedBy";`);

    if (hasColumn(db)) {
        db.exec(`ALTER TABLE "MediaText" DROP COLUMN "correctedByBatchId";`);
    }
}
