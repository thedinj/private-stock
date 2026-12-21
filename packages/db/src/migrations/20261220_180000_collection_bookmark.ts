import type { Database } from "better-sqlite3";

/**
 * Bookmarks in saved views and playlists (§14c "A bookmark"): one person's place in a long list,
 * set by hand. See `init.ts` for the columns.
 */
export function up(db: Database): void {
    db.exec(`
        CREATE TABLE IF NOT EXISTS "CollectionBookmark" (
            "userId" TEXT NOT NULL,
            "kind" TEXT NOT NULL CHECK("kind" IN ('filter', 'playlist')),
            "collectionId" TEXT NOT NULL,
            "mediaId" TEXT NOT NULL,
            "sortJson" TEXT NOT NULL CHECK(length("sortJson") <= 200),
            "sortKeyJson" TEXT NOT NULL CHECK(length("sortKeyJson") <= 2000),
            "position" INTEGER NOT NULL,
            "total" INTEGER NOT NULL,
            "setAt" DATETIME NOT NULL,
            PRIMARY KEY ("userId", "kind", "collectionId"),
            FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS "idx_CollectionBookmark_lookup"
            ON "CollectionBookmark" ("kind", "collectionId");
    `);
}

export function down(db: Database): void {
    db.exec(`
        DROP INDEX IF EXISTS "idx_CollectionBookmark_lookup";
        DROP TABLE IF EXISTS "CollectionBookmark";
    `);
}
