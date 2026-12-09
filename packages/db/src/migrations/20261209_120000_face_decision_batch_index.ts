import type { Database } from "better-sqlite3";

/**
 * The face decision behind a tag batch, looked up from the batch (§14i "At a glance"): "Where
 * names come from" asks it of every video's first performer tag, to count a face match somebody
 * confirmed for the face rather than for their hand.
 */
export function up(db: Database): void {
    db.exec(`
        CREATE INDEX IF NOT EXISTS "idx_FaceDecision_tagBatch"
            ON "FaceDecision" ("tagBatchId") WHERE "tagBatchId" IS NOT NULL;
    `);
}

export function down(db: Database): void {
    db.exec(`DROP INDEX IF EXISTS "idx_FaceDecision_tagBatch";`);
}
