import type { Database } from "better-sqlite3";

/**
 * A pour on one idea (§14j "A theme"): `Pour."theme"`, null for the mix, so the card can name the
 * evening without reading its entries. And the index "Newly named" reads: what the library found
 * a name for lately, which is a sliver of `MediaTag`.
 */
const has = (db: Database): boolean =>
    (db.prepare(`SELECT "name" FROM pragma_table_info('Pour')`).all() as { name: string }[]).some(
        (row) => row.name === "theme"
    );

export function up(db: Database): void {
    if (!has(db)) {
        db.exec(`ALTER TABLE "Pour" ADD COLUMN "theme" TEXT
                     CHECK("theme" IS NULL OR length("theme") BETWEEN 1 AND 32);`);
    }

    db.exec(`
        CREATE INDEX IF NOT EXISTS "idx_MediaTag_foundBy"
            ON "MediaTag" ("createdAt", "mediaId") WHERE "foundBy" IS NOT NULL;
    `);
}

export function down(db: Database): void {
    db.exec(`DROP INDEX IF EXISTS "idx_MediaTag_foundBy";`);

    if (has(db)) db.exec(`ALTER TABLE "Pour" DROP COLUMN "theme";`);
}
