import type { Database } from "better-sqlite3";

/**
 * How sharp a tag's picture can look (§6 "How sharp a picture is"): the source pixels its crop
 * spans across. Measured from now on as each picture is cut; filled here for the ones already
 * cut, from the item each came from. A picture whose item has since been purged stays NULL, as
 * there is nothing left to measure it by.
 *
 * Guarded, as every column added after the baseline is: a database built from `init.ts` and then
 * replayed (`docker/smoke.sh`) already has the column.
 */
const hasColumn = (db: Database): boolean =>
    db.prepare(`SELECT 1 FROM pragma_table_info('TagPicture') WHERE "name" = 'sourcePx'`).get() !==
    undefined;

export function up(db: Database): void {
    if (!hasColumn(db)) {
        db.exec(`ALTER TABLE "TagPicture" ADD COLUMN "sourcePx" INTEGER;`);
    }

    db.exec(`
        UPDATE "TagPicture"
           SET "sourcePx" = (SELECT CAST(round("TagPicture"."cropW" * m."width") AS INTEGER)
                               FROM "Media" m WHERE m."id" = "TagPicture"."mediaId")
         WHERE "mediaId" IS NOT NULL AND "sourcePx" IS NULL;
    `);
}

export function down(db: Database): void {
    if (hasColumn(db)) {
        db.exec(`ALTER TABLE "TagPicture" DROP COLUMN "sourcePx";`);
    }
}
