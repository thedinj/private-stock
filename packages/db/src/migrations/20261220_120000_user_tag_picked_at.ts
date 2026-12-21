import type { Database } from "better-sqlite3";

/**
 * When somebody last filtered by a tag (§14e "Which chips a facet shows"): the filter panel offers
 * a person's recent picks first, so the performer they want is a chip rather than a search past
 * the twenty most used.
 *
 * On `UserTag`, the row that already holds one person's marks on one tag, rather than a table of
 * its own: a pick is one more such mark, at most one per person per tag, and the merge that
 * carries favourites carries it with them.
 *
 * Guarded, as every column added after the baseline is: a database built from `init.ts` and then
 * replayed (`docker/smoke.sh`) already has the column.
 */
const hasColumn = (db: Database): boolean =>
    db.prepare(`SELECT 1 FROM pragma_table_info('UserTag') WHERE "name" = 'pickedAt'`).get() !==
    undefined;

export function up(db: Database): void {
    if (!hasColumn(db)) {
        db.exec(`ALTER TABLE "UserTag" ADD COLUMN "pickedAt" DATETIME;`);
    }

    db.exec(`
        CREATE INDEX IF NOT EXISTS "idx_UserTag_picked"
            ON "UserTag" ("userId", "pickedAt") WHERE "pickedAt" IS NOT NULL;
    `);
}

export function down(db: Database): void {
    db.exec(`DROP INDEX IF EXISTS "idx_UserTag_picked";`);

    if (hasColumn(db)) {
        db.exec(`ALTER TABLE "UserTag" DROP COLUMN "pickedAt";`);
    }
}
