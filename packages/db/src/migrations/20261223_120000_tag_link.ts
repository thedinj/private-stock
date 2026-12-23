import type { Database } from "better-sqlite3";

/**
 * A tag's links (§6 "A tag's links"): web addresses kept with it, in the order they were given.
 */
export function up(db: Database): void {
    db.exec(`
        CREATE TABLE IF NOT EXISTS "TagLink" (
            "tagId" TEXT NOT NULL REFERENCES "Tag" ("id") ON DELETE CASCADE,
            "url" TEXT NOT NULL CHECK(length("url") BETWEEN 1 AND 500),
            "position" INTEGER NOT NULL,
            PRIMARY KEY ("tagId", "url")
        ) WITHOUT ROWID;
    `);
}

export function down(db: Database): void {
    db.exec(`DROP TABLE IF EXISTS "TagLink";`);
}
