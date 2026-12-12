import type { Database } from "better-sqlite3";

/**
 * Which engine read a string (§5d "A second reading on the desktop"): `MediaText.reader`.
 *
 * Until now the reconciler was the only writer and replaced an item's unreviewed rows wholesale.
 * The desktop helper's GPU reader stores its findings beside Tesseract's, so each run has to
 * replace only its own: the column says whose a row is. Every existing row is Tesseract's, which
 * is what the default says.
 *
 * Open text with a length CHECK rather than an IN list, for `MediaStage.stage`'s reason: SQLite
 * cannot alter a CHECK, and a closed list would make a third reader a table rebuild. The
 * vocabulary is `ocrReaderSchema` in @private-stock/core.
 *
 * Idempotent: a database built by `init.ts` already has the column. The definition is written
 * out exactly as `init.ts` writes it, because the drift test compares the stored SQL.
 */
const DEFINITION = `"reader" TEXT NOT NULL DEFAULT 'tesseract' CHECK(length("reader") BETWEEN 1 AND 20)`;

const hasColumn = (db: Database): boolean =>
    db.prepare(`SELECT 1 FROM pragma_table_info('MediaText') WHERE "name" = 'reader'`).get() !==
    undefined;

export function up(db: Database): void {
    if (!hasColumn(db)) {
        db.exec(`ALTER TABLE "MediaText" ADD COLUMN ${DEFINITION};`);
    }
}

/** The desktop readings go with the column: without it they would pass for Tesseract's. */
export function down(db: Database): void {
    if (hasColumn(db)) {
        db.exec(`
            DELETE FROM "MediaText" WHERE "reader" <> 'tesseract';
            DELETE FROM "MediaStage" WHERE "stage" = 'ocrDesktop';
            ALTER TABLE "MediaText" DROP COLUMN "reader";
        `);
    }
}
