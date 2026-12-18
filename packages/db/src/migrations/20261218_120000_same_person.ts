import type { Database } from "better-sqlite3";

/**
 * One person, two tags (§5f "One person, two tags"): the pairs the detectors found and the
 * decisions about them. Written out exactly as `init.ts` writes them, because the drift test
 * compares the stored SQL.
 */
export function up(db: Database): void {
    db.exec(`
        CREATE TABLE IF NOT EXISTS "SamePersonPair" (
            "tagId" TEXT NOT NULL REFERENCES "Tag" ("id") ON DELETE CASCADE,
            "otherTagId" TEXT NOT NULL REFERENCES "Tag" ("id") ON DELETE CASCADE,
            "domain" TEXT NOT NULL CHECK(length("domain") BETWEEN 1 AND 32),
            "kind" TEXT NOT NULL CHECK("kind" IN ('faces', 'noOwnFace', 'onePerson')),
            "rank" INTEGER NOT NULL,
            "similarity" REAL,
            "items" INTEGER,
            "outOf" INTEGER,
            PRIMARY KEY ("tagId", "otherTagId")
        ) WITHOUT ROWID;

        CREATE TABLE IF NOT EXISTS "SamePersonDecision" (
            "tagIdLow" TEXT NOT NULL REFERENCES "Tag" ("id") ON DELETE CASCADE,
            "tagIdHigh" TEXT NOT NULL REFERENCES "Tag" ("id") ON DELETE CASCADE,
            "state" TEXT NOT NULL CHECK("state" IN ('later', 'different')),
            "items" INTEGER,
            "decidedByUserId" TEXT REFERENCES "User" ("id") ON DELETE SET NULL,
            "decidedAt" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CHECK("tagIdLow" < "tagIdHigh"),
            PRIMARY KEY ("tagIdLow", "tagIdHigh")
        ) WITHOUT ROWID;
`);
}

export function down(db: Database): void {
    db.exec(`DROP TABLE IF EXISTS "SamePersonDecision";
             DROP TABLE IF EXISTS "SamePersonPair";`);
}
