import type { Database } from "better-sqlite3";

/**
 * Clearing out (§10j): a send to the bin from a pile or a performer's nuke, the items somebody
 * spared from the piles, and each trash entry's link to the send it came from. See `init.ts`
 * for the columns.
 */
const hasColumn = (db: Database): boolean =>
    db
        .prepare(`SELECT 1 FROM pragma_table_info('TrashEntry') WHERE "name" = 'clearOutId'`)
        .get() !== undefined;

export function up(db: Database): void {
    db.exec(`
        CREATE TABLE IF NOT EXISTS "ClearOut" (
            "id" TEXT NOT NULL PRIMARY KEY,
            "userId" TEXT REFERENCES "User" ("id") ON DELETE SET NULL,
            "domain" TEXT NOT NULL CHECK(length("domain") BETWEEN 1 AND 32),
            "kind" TEXT NOT NULL CHECK("kind" IN ('pile', 'performer')),
            "tagId" TEXT REFERENCES "Tag" ("id") ON DELETE SET NULL,
            "summary" TEXT NOT NULL CHECK(length("summary") BETWEEN 1 AND 300),
            "paramsJson" TEXT NOT NULL CHECK(length("paramsJson") <= 100000),
            "itemCount" INTEGER NOT NULL DEFAULT 0,
            "bytes" INTEGER NOT NULL DEFAULT 0,
            "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "finishedAt" DATETIME
        );

        CREATE TABLE IF NOT EXISTS "ClearOutSpare" (
            "userId" TEXT NOT NULL REFERENCES "User" ("id") ON DELETE CASCADE,
            "mediaId" TEXT NOT NULL REFERENCES "Media" ("id") ON DELETE CASCADE,
            "sparedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY ("userId", "mediaId")
        ) WITHOUT ROWID;

        CREATE INDEX IF NOT EXISTS "idx_ClearOutSpare_mediaId" ON "ClearOutSpare" ("mediaId");
    `);

    // Idempotent: a database built by init.ts already has the column, and SQLite has no
    // ADD COLUMN IF NOT EXISTS.
    if (!hasColumn(db)) {
        db.exec(
            `ALTER TABLE "TrashEntry" ADD COLUMN "clearOutId" TEXT
                 REFERENCES "ClearOut" ("id") ON DELETE SET NULL;`
        );
    }

    db.exec(`
        CREATE INDEX IF NOT EXISTS "idx_TrashEntry_clearOutId" ON "TrashEntry" ("clearOutId")
            WHERE "clearOutId" IS NOT NULL;
    `);
}

export function down(db: Database): void {
    db.exec(`DROP INDEX IF EXISTS "idx_TrashEntry_clearOutId";`);

    if (hasColumn(db)) {
        db.exec(`ALTER TABLE "TrashEntry" DROP COLUMN "clearOutId";`);
    }

    db.exec(`
        DROP INDEX IF EXISTS "idx_ClearOutSpare_mediaId";
        DROP TABLE IF EXISTS "ClearOutSpare";
        DROP TABLE IF EXISTS "ClearOut";
    `);
}
