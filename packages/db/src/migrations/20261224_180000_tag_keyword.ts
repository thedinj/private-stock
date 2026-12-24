import type { Database } from "better-sqlite3";

/**
 * Keywords on performers and sources (§6 "Keywords on performers and sources"): a tag described
 * by other tags. Whose an assignment is follows from the keyword's own owner, so it has no column.
 */
export function up(db: Database): void {
    db.exec(`
        CREATE TABLE IF NOT EXISTS "TagKeyword" (
            "tagId" TEXT NOT NULL REFERENCES "Tag" ("id") ON DELETE CASCADE,
            "keywordId" TEXT NOT NULL REFERENCES "Tag" ("id") ON DELETE CASCADE,
            "createdById" TEXT REFERENCES "User" ("id") ON DELETE SET NULL,
            "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CHECK("tagId" <> "keywordId"),
            PRIMARY KEY ("tagId", "keywordId")
        ) WITHOUT ROWID;

        CREATE INDEX IF NOT EXISTS "idx_TagKeyword_keywordId"
            ON "TagKeyword" ("keywordId", "tagId");
    `);
}

export function down(db: Database): void {
    db.exec(`DROP TABLE IF EXISTS "TagKeyword";`);
}
