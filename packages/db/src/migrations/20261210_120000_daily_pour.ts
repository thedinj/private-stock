import type { Database } from "better-sqlite3";

/**
 * The daily pour (§14j): an evening's worth of videos dealt once a day per person and room, kept
 * so the set holds still while it is watched -- recomputed, it would reshuffle as each item left
 * "never opened" -- and so the last fortnight can be looked back on.
 */
export function up(db: Database): void {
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
    `);
}

export function down(db: Database): void {
    db.exec(`DROP TABLE IF EXISTS "DailyPour";`);
}
