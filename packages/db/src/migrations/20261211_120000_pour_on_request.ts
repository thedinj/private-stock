import type { Database } from "better-sqlite3";
import { randomUUID } from "node:crypto";

/**
 * The pour is asked for, and as often as wanted (§14j): each has an id of its own where it was
 * one row per person, room and day. The daily ones are kept.
 */

const tableExists = (db: Database, name: string): boolean =>
    db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(name) !==
    undefined;

export function up(db: Database): void {
    db.exec(`
        CREATE TABLE IF NOT EXISTS "Pour" (
            "id" TEXT PRIMARY KEY,
            "userId" TEXT NOT NULL,
            "domain" TEXT NOT NULL CHECK(length("domain") BETWEEN 1 AND 32),
            "itemsJson" TEXT NOT NULL CHECK(length("itemsJson") <= 20000),
            "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS "idx_Pour_room" ON "Pour" ("userId", "domain", "createdAt");
    `);

    if (!tableExists(db, "DailyPour")) return;

    const daily = db
        .prepare(
            `SELECT "userId", "domain", "itemsJson", "createdAt" FROM "DailyPour" ORDER BY "day"`
        )
        .all() as { userId: string; domain: string; itemsJson: string; createdAt: string }[];
    const insert = db.prepare(
        `INSERT INTO "Pour" ("id", "userId", "domain", "itemsJson", "createdAt")
         VALUES (?, ?, ?, ?, ?)`
    );

    for (const row of daily) {
        insert.run(randomUUID(), row.userId, row.domain, row.itemsJson, row.createdAt);
    }

    db.exec(`DROP TABLE "DailyPour";`);
}

/** Back to one a day: a day's last pour stands for it. */
export function down(db: Database): void {
    db.exec(`
        CREATE TABLE IF NOT EXISTS "DailyPour" (
            "userId" TEXT NOT NULL,
            "domain" TEXT NOT NULL CHECK(length("domain") BETWEEN 1 AND 32),
            "day" TEXT NOT NULL CHECK(length("day") = 10),
            "itemsJson" TEXT NOT NULL CHECK(length("itemsJson") <= 20000),
            "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY ("userId", "domain", "day"),
            FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE
        );
        INSERT OR REPLACE INTO "DailyPour" ("userId", "domain", "day", "itemsJson", "createdAt")
        SELECT "userId", "domain", date("createdAt"), "itemsJson", "createdAt"
          FROM "Pour" ORDER BY "createdAt", "rowid";
        DROP TABLE "Pour";
    `);
}
