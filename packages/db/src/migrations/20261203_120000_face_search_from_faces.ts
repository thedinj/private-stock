import type { Database } from "better-sqlite3";

/**
 * A face search asked from faces already stored (§5f "New people", "Elsewhere").
 *
 * `FaceSearch."fromFacesJson"`: the stored faces of a person — `[{ mediaId, vectorIndex }]` — to
 * search the library with, instead of a frame read from the original. Null for every search made
 * from a frame, which is all of them until now. The row's `mediaId` is the first of the person's
 * items, so the item's `faceSearch` job runs it as it runs that item's frames.
 */
const hasColumn = (db: Database): boolean =>
    db
        .prepare(`SELECT 1 FROM pragma_table_info('FaceSearch') WHERE "name" = 'fromFacesJson'`)
        .get() !== undefined;

export function up(db: Database): void {
    if (!hasColumn(db)) {
        db.exec(`ALTER TABLE "FaceSearch" ADD COLUMN "fromFacesJson" TEXT
                     CHECK("fromFacesJson" IS NULL OR length("fromFacesJson") <= 20000);`);
    }
}

export function down(db: Database): void {
    if (hasColumn(db)) {
        db.exec(`ALTER TABLE "FaceSearch" DROP COLUMN "fromFacesJson";`);
    }
}
