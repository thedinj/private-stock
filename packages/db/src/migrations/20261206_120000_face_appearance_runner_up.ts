import type { Database } from "better-sqlite3";

/**
 * What a Review card says about a match (§5f "How sure"): who the runner-up is, and how alike the
 * clearest face alone is.
 *
 * `FaceAppearance."secondTagId"`: the performer behind `"second"`, so a card can name who else it
 * could be. `FaceAppearance."bestFaceScore"`: the clearest face's own similarity to the matched
 * performer's reference, beside the person's as a whole in `"score"`. Both null until the next
 * references run fills them, which it does on its first pass after the upgrade.
 */
const columns = (db: Database): Set<string> =>
    new Set(
        (
            db.prepare(`SELECT "name" FROM pragma_table_info('FaceAppearance')`).all() as {
                name: string;
            }[]
        ).map((row) => row.name)
    );

export function up(db: Database): void {
    const have = columns(db);

    if (!have.has("secondTagId")) {
        db.exec(`ALTER TABLE "FaceAppearance" ADD COLUMN "secondTagId" TEXT
                     REFERENCES "Tag" ("id") ON DELETE SET NULL;`);
    }
    if (!have.has("bestFaceScore")) {
        db.exec(`ALTER TABLE "FaceAppearance" ADD COLUMN "bestFaceScore" REAL;`);
    }
}

export function down(db: Database): void {
    const have = columns(db);

    if (have.has("bestFaceScore")) {
        db.exec(`ALTER TABLE "FaceAppearance" DROP COLUMN "bestFaceScore";`);
    }
    if (have.has("secondTagId")) {
        db.exec(`ALTER TABLE "FaceAppearance" DROP COLUMN "secondTagId";`);
    }
}
