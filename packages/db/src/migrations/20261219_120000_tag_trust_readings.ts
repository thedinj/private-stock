import type { Database } from "better-sqlite3";

/**
 * A source whose name is trusted on screen (§5d "A trusted source"): every pair for it -- read
 * right or misread -- is accepted by itself, so the misspellings of a watermark stop waiting in
 * To tag. `1` or NULL, as every boolean is.
 *
 * Guarded, as every column added after the baseline is: a database built from `init.ts` and then
 * replayed (`docker/smoke.sh`) already has the column.
 */
const hasColumn = (db: Database): boolean =>
    db.prepare(`SELECT 1 FROM pragma_table_info('Tag') WHERE "name" = 'trustReadings'`).get() !==
    undefined;

export function up(db: Database): void {
    if (!hasColumn(db)) {
        db.exec(
            `ALTER TABLE "Tag" ADD COLUMN "trustReadings" INTEGER
                 CHECK("trustReadings" IS NULL OR "trustReadings" = 1);`
        );
    }
}

export function down(db: Database): void {
    if (hasColumn(db)) {
        db.exec(`ALTER TABLE "Tag" DROP COLUMN "trustReadings";`);
    }
}
