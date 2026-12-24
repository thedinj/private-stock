import type { Database } from "better-sqlite3";

/**
 * Mystery performers (§6): `Tag.unnamed` marks a performer whose name is only a label, and
 * `NameProposal.namedMystery` remembers that adding a name named one, so its undo can put the
 * mark back. `1` or NULL, as every boolean is.
 *
 * Guarded, as every column added after the baseline is: a database built from `init.ts` and then
 * replayed (`docker/smoke.sh`) already has the columns.
 */
const COLUMNS = [
    { table: "Tag", column: "unnamed" },
    { table: "NameProposal", column: "namedMystery" },
] as const;

const hasColumn = (db: Database, table: string, column: string): boolean =>
    db.prepare(`SELECT 1 FROM pragma_table_info(?) WHERE "name" = ?`).get(table, column) !==
    undefined;

export function up(db: Database): void {
    for (const { table, column } of COLUMNS) {
        if (!hasColumn(db, table, column)) {
            db.exec(
                `ALTER TABLE "${table}" ADD COLUMN "${column}" INTEGER
                     CHECK("${column}" IS NULL OR "${column}" = 1);`
            );
        }
    }
}

export function down(db: Database): void {
    for (const { table, column } of COLUMNS) {
        if (hasColumn(db, table, column)) {
            db.exec(`ALTER TABLE "${table}" DROP COLUMN "${column}";`);
        }
    }
}
