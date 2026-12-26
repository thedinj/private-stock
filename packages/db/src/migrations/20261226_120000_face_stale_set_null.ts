import type { Database } from "better-sqlite3";

/**
 * Deleting a performer with confirmed faces failed (§5f "Only what changed").
 *
 * `ON DELETE SET NULL` is an UPDATE that SQLite runs as OR ABORT, and the conflict rule of the
 * statement firing a trigger overrides an `INSERT OR IGNORE` inside it. So clearing `Face.tagId`
 * marked the performer stale once for each face, and the second was a UNIQUE failure. Clearing
 * `MediaTag.createdById` or `batchId` failed the same way, for a deleted account or batch.
 * `ON CONFLICT DO NOTHING` is not overridden.
 */
export function up(db: Database): void {
    db.exec(`
        DROP TRIGGER IF EXISTS "Face_stale_au";
        CREATE TRIGGER IF NOT EXISTS "Face_stale_au"
            AFTER UPDATE OF "tagId", "scatteredAt", "skippedAt" ON "Face"
            WHEN OLD."tagId" IS NOT NEW."tagId" OR OLD."scatteredAt" IS NOT NEW."scatteredAt"
                 OR OLD."skippedAt" IS NOT NEW."skippedAt"
        BEGIN
            INSERT INTO "FaceStale" ("kind", "id") VALUES ('item', NEW."mediaId")
                ON CONFLICT DO NOTHING;
            INSERT INTO "FaceStale" ("kind", "id")
                SELECT 'tag', OLD."tagId"
                 WHERE OLD."tagId" IS NOT NULL AND OLD."tagId" IS NOT NEW."tagId"
                ON CONFLICT DO NOTHING;
            INSERT INTO "FaceStale" ("kind", "id")
                SELECT 'tag', NEW."tagId"
                 WHERE NEW."tagId" IS NOT NULL AND OLD."tagId" IS NOT NEW."tagId"
                ON CONFLICT DO NOTHING;
        END;

        DROP TRIGGER IF EXISTS "MediaTag_stale_au";
        CREATE TRIGGER IF NOT EXISTS "MediaTag_stale_au" AFTER UPDATE ON "MediaTag"
            WHEN OLD."userId" IS NULL OR NEW."userId" IS NULL
        BEGIN
            INSERT INTO "FaceStale" ("kind", "id")
                SELECT 'tag', t."id" FROM "Tag" t
                 WHERE t."id" IN (OLD."tagId", NEW."tagId") AND t."kind" = 'performer'
                ON CONFLICT DO NOTHING;
        END;
    `);
}

export function down(db: Database): void {
    db.exec(`
        DROP TRIGGER IF EXISTS "Face_stale_au";
        CREATE TRIGGER IF NOT EXISTS "Face_stale_au"
            AFTER UPDATE OF "tagId", "scatteredAt", "skippedAt" ON "Face"
            WHEN OLD."tagId" IS NOT NEW."tagId" OR OLD."scatteredAt" IS NOT NEW."scatteredAt"
                 OR OLD."skippedAt" IS NOT NEW."skippedAt"
        BEGIN
            INSERT OR IGNORE INTO "FaceStale" ("kind", "id") VALUES ('item', NEW."mediaId");
            INSERT OR IGNORE INTO "FaceStale" ("kind", "id")
                SELECT 'tag', OLD."tagId"
                 WHERE OLD."tagId" IS NOT NULL AND OLD."tagId" IS NOT NEW."tagId";
            INSERT OR IGNORE INTO "FaceStale" ("kind", "id")
                SELECT 'tag', NEW."tagId"
                 WHERE NEW."tagId" IS NOT NULL AND OLD."tagId" IS NOT NEW."tagId";
        END;

        DROP TRIGGER IF EXISTS "MediaTag_stale_au";
        CREATE TRIGGER IF NOT EXISTS "MediaTag_stale_au" AFTER UPDATE ON "MediaTag"
            WHEN OLD."userId" IS NULL OR NEW."userId" IS NULL
        BEGIN
            INSERT OR IGNORE INTO "FaceStale" ("kind", "id")
                SELECT 'tag', t."id" FROM "Tag" t
                 WHERE t."id" IN (OLD."tagId", NEW."tagId") AND t."kind" = 'performer';
        END;
    `);
}
