import type { Database } from "better-sqlite3";

/**
 * When each rating and heart was made, and watched by the date alone (§14b, §14i).
 *
 * `UserMedia."ratedAt"` and `"favoritedAt"`, and `UserTag."favoritedAt"`: the date of the
 * designation that stands -- a re-rating moves it, clearing either clears it. "Hot right now"
 * counts a recent 4-5★ rating or heart, and neither could say when before.
 *
 * **The backfill.** Nothing recorded when the existing ones were made, so each takes the row's
 * `updatedAt`: the last time anything on the row changed, and so the latest the designation can
 * have been made. Most rows are exact or nearly -- a rating is usually the last thing done to an
 * item -- and the bulk of the production ratings were entered on one day in the first week, well
 * outside any window a card looks back over. A `UserTag` row holds nothing but the heart, so its
 * `updatedAt` is the heart's date.
 *
 * **Watched becomes the date alone.** A rating counts as watched, and was read beside
 * `watchedAt` (`WATCHED` was `watchedAt IS NOT NULL OR rating IS NOT NULL`), which left every item
 * rated without thirty seconds of playback watched but with no date. Rating now stamps
 * `watchedAt` when it is empty, and here every rated row without one gets its last view, or the
 * row's `updatedAt` when it was never played -- before or at the rating, as a first watch should
 * be. `down` drops the new columns and leaves the stamped `watchedAt`: under the old rule those
 * rows were watched anyway.
 */
const COLUMNS: { table: string; name: string }[] = [
    { table: "UserMedia", name: "ratedAt" },
    { table: "UserMedia", name: "favoritedAt" },
    { table: "UserTag", name: "favoritedAt" },
];

const hasColumn = (db: Database, table: string, name: string): boolean =>
    db.prepare(`SELECT 1 FROM pragma_table_info(?) WHERE "name" = ?`).get(table, name) !==
    undefined;

export function up(db: Database): void {
    for (const column of COLUMNS) {
        if (!hasColumn(db, column.table, column.name)) {
            db.exec(`ALTER TABLE "${column.table}" ADD COLUMN "${column.name}" DATETIME;`);
        }
    }

    db.exec(`
        UPDATE "UserMedia" SET "ratedAt" = "updatedAt"
         WHERE "rating" IS NOT NULL AND "ratedAt" IS NULL;
        UPDATE "UserMedia" SET "favoritedAt" = "updatedAt"
         WHERE "favorite" IS NOT NULL AND "favoritedAt" IS NULL;
        UPDATE "UserMedia" SET "watchedAt" = coalesce("lastViewedAt", "updatedAt")
         WHERE "rating" IS NOT NULL AND "watchedAt" IS NULL;
        UPDATE "UserTag" SET "favoritedAt" = "updatedAt"
         WHERE "favorite" IS NOT NULL AND "favoritedAt" IS NULL;
    `);
}

export function down(db: Database): void {
    for (const column of COLUMNS) {
        if (hasColumn(db, column.table, column.name)) {
            db.exec(`ALTER TABLE "${column.table}" DROP COLUMN "${column.name}";`);
        }
    }
}
