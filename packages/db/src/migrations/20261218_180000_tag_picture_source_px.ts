import type { Database } from "better-sqlite3";

/**
 * How sharp a tag's picture can look (§6 "How sharp a picture is"): the source pixels its crop
 * spans across. Measured from now on as each picture is cut; filled here for the ones already
 * cut, from the item each came from. A picture whose item has since been purged stays NULL, as
 * there is nothing left to measure it by.
 */
export function up(db: Database): void {
    db.exec(`
        ALTER TABLE "TagPicture" ADD COLUMN "sourcePx" INTEGER;

        UPDATE "TagPicture"
           SET "sourcePx" = (SELECT CAST(round("TagPicture"."cropW" * m."width") AS INTEGER)
                               FROM "Media" m WHERE m."id" = "TagPicture"."mediaId")
         WHERE "mediaId" IS NOT NULL;
    `);
}

export function down(db: Database): void {
    db.exec(`ALTER TABLE "TagPicture" DROP COLUMN "sourcePx";`);
}
