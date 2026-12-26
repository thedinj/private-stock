import type { Database } from "better-sqlite3";

/**
 * An account's mark (§12c "Your mark"): letters or an emblem, in a color. All NULL is what every
 * account had before, the first letter of its name in the room's accent.
 */
const COLUMNS = [
    ["markLetters", 32],
    ["markEmblem", 32],
    ["markColor", 32],
] as const;

const hasColumn = (db: Database, name: string): boolean =>
    db.prepare(`SELECT 1 FROM pragma_table_info('User') WHERE "name" = ?`).get(name) !== undefined;

export function up(db: Database): void {
    for (const [name, max] of COLUMNS) {
        if (!hasColumn(db, name)) {
            db.exec(
                `ALTER TABLE "User" ADD COLUMN "${name}" TEXT CHECK("${name}" IS NULL OR length("${name}") BETWEEN 1 AND ${max});`
            );
        }
    }
}

export function down(db: Database): void {
    for (const [name] of COLUMNS) {
        if (hasColumn(db, name)) {
            db.exec(`ALTER TABLE "User" DROP COLUMN "${name}";`);
        }
    }
}
