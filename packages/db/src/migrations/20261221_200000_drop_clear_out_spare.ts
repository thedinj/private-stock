import type { Database } from "better-sqlite3";

/**
 * Clearing out without sparing (§10j): the pile is looked over in the Library, where rating an
 * item 3★ or favouriting it is what keeps it, so the list of spared items goes. A spare already
 * made is dropped with it; the item it kept simply returns to the pile until it is rated up.
 */
export function up(db: Database): void {
    db.exec(`
        DROP INDEX IF EXISTS "idx_ClearOutSpare_mediaId";
        DROP TABLE IF EXISTS "ClearOutSpare";
    `);
}

export function down(db: Database): void {
    db.exec(`
        CREATE TABLE IF NOT EXISTS "ClearOutSpare" (
            "userId" TEXT NOT NULL REFERENCES "User" ("id") ON DELETE CASCADE,
            "mediaId" TEXT NOT NULL REFERENCES "Media" ("id") ON DELETE CASCADE,
            "sparedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY ("userId", "mediaId")
        ) WITHOUT ROWID;

        CREATE INDEX IF NOT EXISTS "idx_ClearOutSpare_mediaId" ON "ClearOutSpare" ("mediaId");
    `);
}
