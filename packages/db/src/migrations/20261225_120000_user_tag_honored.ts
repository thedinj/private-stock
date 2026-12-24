import type { Database } from "better-sqlite3";

/**
 * Honors (§6): the one tier above a favorite tag, beside the heart it implies. `1` or NULL, as
 * every boolean is, with the date it was bestowed.
 *
 * Guarded, as every column added after the baseline is: a database built from `init.ts` and then
 * replayed (`docker/smoke.sh`) already has the columns.
 */
const COLUMNS = [
    { name: "honored", type: `INTEGER CHECK("honored" IS NULL OR "honored" = 1)` },
    { name: "honoredAt", type: "DATETIME" },
] as const;

const hasColumn = (db: Database, column: string): boolean =>
    db.prepare(`SELECT 1 FROM pragma_table_info('UserTag') WHERE "name" = ?`).get(column) !==
    undefined;

export function up(db: Database): void {
    for (const { name, type } of COLUMNS) {
        if (!hasColumn(db, name)) db.exec(`ALTER TABLE "UserTag" ADD COLUMN "${name}" ${type};`);
    }

    db.exec(
        `CREATE INDEX IF NOT EXISTS "idx_UserTag_honored"
             ON "UserTag" ("userId", "tagId") WHERE "honored" IS NOT NULL;`
    );
}

export function down(db: Database): void {
    db.exec(`DROP INDEX IF EXISTS "idx_UserTag_honored";`);

    for (const { name } of COLUMNS) {
        if (hasColumn(db, name)) db.exec(`ALTER TABLE "UserTag" DROP COLUMN "${name}";`);
    }
}
