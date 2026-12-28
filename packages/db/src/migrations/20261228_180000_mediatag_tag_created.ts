import type { Database } from "better-sqlite3";

/**
 * `idx_MediaTag_tagId` gains `createdAt`, so the Tags lists' "last tagged" is read from the index
 * (§20 "The Tags lists, page by page"): it was the one column that sent every assignment to its
 * row, ~640 of the ~1,825 pages a list's rows cost cold on the real library.
 */
export function up(db: Database): void {
    db.exec(`
        DROP INDEX IF EXISTS "idx_MediaTag_tagId";
        CREATE INDEX IF NOT EXISTS "idx_MediaTag_tagId"
            ON "MediaTag" ("tagId", "userId", "mediaId", "createdAt");
    `);
}

export function down(db: Database): void {
    db.exec(`
        DROP INDEX IF EXISTS "idx_MediaTag_tagId";
        CREATE INDEX IF NOT EXISTS "idx_MediaTag_tagId"
            ON "MediaTag" ("tagId", "userId", "mediaId");
    `);
}
