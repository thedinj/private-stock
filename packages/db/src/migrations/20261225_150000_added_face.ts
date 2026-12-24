import type { Database } from "better-sqlite3";

/**
 * Faces added from a frame (§5f "A face the scan missed"): which `Face` rows somebody added, the
 * size of each one's own picture, and the decision that added it.
 */
export function up(db: Database): void {
    db.exec(`
        CREATE TABLE IF NOT EXISTS "AddedFace" (
            "faceId" TEXT NOT NULL PRIMARY KEY REFERENCES "Face" ("id") ON DELETE CASCADE,
            "width" INTEGER NOT NULL,
            "height" INTEGER NOT NULL,
            "decisionId" TEXT CHECK(length("decisionId") <= 64),
            "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
    `);
}

/** The faces go too: with no picture of their own, a sprite tile would be shown for them. */
export function down(db: Database): void {
    db.exec(`
        DELETE FROM "Face" WHERE "id" IN (SELECT "faceId" FROM "AddedFace");
        DROP TABLE IF EXISTS "AddedFace";
    `);
}
