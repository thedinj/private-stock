import type { Database } from "better-sqlite3";

/**
 * New names (§5d "New names"): the `NameProposal` table of decisions about names proposed from what
 * was read on screen. Written out exactly as `init.ts` writes it, because the drift test compares
 * the stored SQL.
 */
export function up(db: Database): void {
    db.exec(`        CREATE TABLE IF NOT EXISTS "NameProposal" (
            "id" TEXT PRIMARY KEY NOT NULL,
            "domain" TEXT NOT NULL CHECK(length("domain") BETWEEN 1 AND 32),
            "nameKey" TEXT NOT NULL CHECK(length("nameKey") BETWEEN 1 AND 64),
            "evidence" TEXT NOT NULL DEFAULT 'handle' CHECK("evidence" IN ('handle')),
            "state" TEXT NOT NULL CHECK("state" IN ('later', 'notName', 'added')),
            "note" TEXT CHECK("note" IS NULL OR length("note") <= 500),
            "itemCount" INTEGER NOT NULL DEFAULT 0,
            "tagId" TEXT REFERENCES "Tag" ("id") ON DELETE SET NULL,
            "batchId" TEXT REFERENCES "TagBatch" ("id") ON DELETE SET NULL,
            "coinedTag" INTEGER CHECK("coinedTag" IS NULL OR "coinedTag" = 1),
            "addedAliases" TEXT CHECK("addedAliases" IS NULL OR json_valid("addedAliases")),
            "renamedFrom" TEXT CHECK("renamedFrom" IS NULL OR length("renamedFrom") <= 200),
            "decidedByUserId" TEXT REFERENCES "User" ("id") ON DELETE SET NULL,
            "decidedAt" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE ("domain", "nameKey")
        );`);
}

export function down(db: Database): void {
    db.exec(`DROP TABLE IF EXISTS "NameProposal";`);
}
