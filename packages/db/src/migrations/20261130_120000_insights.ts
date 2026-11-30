import type { Database } from "better-sqlite3";

/**
 * Insights (§14i): a snapshot per person per room, and the entries they put away.
 *
 * New tables only, so idempotent through `IF NOT EXISTS`; down drops them. Nothing existing is
 * read or rewritten -- the first `insights` pass fills the snapshots.
 */
export function up(db: Database): void {
    db.exec(`
        CREATE TABLE IF NOT EXISTS "InsightSnapshot" (
            "userId" TEXT NOT NULL,
            "domain" TEXT NOT NULL CHECK(length("domain") BETWEEN 1 AND 32),
            "payloadJson" TEXT NOT NULL CHECK(length("payloadJson") <= 1000000),
            "computedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY ("userId", "domain"),
            FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS "InsightDismissal" (
            "userId" TEXT NOT NULL,
            "list" TEXT NOT NULL CHECK(length("list") BETWEEN 1 AND 40),
            "tagId" TEXT NOT NULL,
            "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY ("userId", "list", "tagId"),
            FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE,
            FOREIGN KEY ("tagId") REFERENCES "Tag" ("id") ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS "idx_InsightDismissal_tag" ON "InsightDismissal" ("tagId");
    `);
}

export function down(db: Database): void {
    db.exec(`DROP TABLE IF EXISTS "InsightDismissal"; DROP TABLE IF EXISTS "InsightSnapshot";`);
}
