import type { Database } from "better-sqlite3";

/**
 * A suggestion set aside (§5f "Suggestions"): "unsure if this is them", per face and performer,
 * not suggested again until somebody asks about it again.
 */
export function up(db: Database): void {
    db.exec(`
        CREATE TABLE IF NOT EXISTS "FaceSetAside" (
            "faceId" TEXT NOT NULL REFERENCES "Face" ("id") ON DELETE CASCADE,
            "tagId" TEXT NOT NULL REFERENCES "Tag" ("id") ON DELETE CASCADE,
            "decidedByUserId" TEXT REFERENCES "User" ("id") ON DELETE SET NULL,
            "decidedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "decisionId" TEXT CHECK(length("decisionId") <= 64),
            PRIMARY KEY ("faceId", "tagId")
        ) WITHOUT ROWID;

        CREATE INDEX IF NOT EXISTS "idx_FaceSetAside_tag" ON "FaceSetAside" ("tagId", "faceId");

        CREATE INDEX IF NOT EXISTS "idx_FaceSetAside_decision"
            ON "FaceSetAside" ("decisionId") WHERE "decisionId" IS NOT NULL;
    `);
}

export function down(db: Database): void {
    db.exec(`DROP TABLE IF EXISTS "FaceSetAside";`);
}
