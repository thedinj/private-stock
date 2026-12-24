import type { Database } from "better-sqlite3";

/**
 * The home page's decks (§20 "Home draws from decks"): shuffles kept between visits, so opening
 * the page never waits for one.
 */
export function up(db: Database): void {
    db.exec(`
        CREATE TABLE IF NOT EXISTS "HomeDeck" (
            "userId" TEXT NOT NULL,
            "deck" TEXT NOT NULL CHECK(length("deck") BETWEEN 1 AND 64),
            "dealtAt" INTEGER NOT NULL,
            "cardsJson" TEXT NOT NULL CHECK(length("cardsJson") <= 200000),
            PRIMARY KEY ("userId", "deck"),
            FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE
        );
    `);
}

export function down(db: Database): void {
    db.exec(`DROP TABLE IF EXISTS "HomeDeck";`);
}
