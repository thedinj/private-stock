import type { Database } from "better-sqlite3";

/**
 * `idx_MediaStage_item`: every column of an item's stage outcomes, in one place (§20 "Opening
 * items, and walking your favorites"). Their rows are written stage by stage over months, so
 * opening an item read 28 pages to list them, and reads 5 from this. ~15 MB on the real library.
 *
 * And `idx_Artifact_capture_owner` gains `mediaId`, so which videos somebody has stills from (the
 * library's stills filter) is read from the index alone: 110 pages of rows for 343 stills.
 */
export function up(db: Database): void {
    db.exec(`
        CREATE INDEX IF NOT EXISTS "idx_MediaStage_item"
            ON "MediaStage" ("mediaId", "stage", "version", "state", "attempts", "detail",
                             "requestedByUserId", "at", "recipe");
        DROP INDEX IF EXISTS "idx_Artifact_capture_owner";
        CREATE INDEX IF NOT EXISTS "idx_Artifact_capture_owner"
            ON "Artifact" ("createdByUserId", "generatedAt" DESC, "mediaId")
            WHERE "kind" = 'capture';
    `);
}

export function down(db: Database): void {
    db.exec(`
        DROP INDEX IF EXISTS "idx_MediaStage_item";
        DROP INDEX IF EXISTS "idx_Artifact_capture_owner";
        CREATE INDEX IF NOT EXISTS "idx_Artifact_capture_owner"
            ON "Artifact" ("createdByUserId", "generatedAt" DESC) WHERE "kind" = 'capture';
    `);
}
