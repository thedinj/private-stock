import type { Database } from "better-sqlite3";

/**
 * How OCR reads stopped being a setting (§5d "How OCR reads is fixed"), and the test bench and
 * the tuner that chose its values went with it. Both tables held scratch: a trial was replaced
 * by the next run, and a tuning run was read once, to be shown.
 *
 * Jobs of theirs still waiting go too. Nothing claims those kinds any more, so one would be
 * counted as queued for ever.
 *
 * The `ocr` and `ocr.testSet` rows in "Setting" are left. Nothing reads them, and the second
 * holds text an administrator typed.
 */
export function up(db: Database): void {
    db.exec(`
        DELETE FROM "Job" WHERE "kind" IN ('ocrTrial', 'ocrTune') AND "state" = 'pending';

        DROP TABLE IF EXISTS "OcrTrial";
        DROP INDEX IF EXISTS "idx_OcrTuneRun_createdAt";
        DROP TABLE IF EXISTS "OcrTuneRun";
    `);
}

export function down(db: Database): void {
    db.exec(`
        CREATE TABLE IF NOT EXISTS "OcrTrial" (
            "id" TEXT NOT NULL PRIMARY KEY,
            "mediaId" TEXT NOT NULL,
            "side" TEXT NOT NULL CHECK("side" IN ('current', 'candidate')),
            "settingsJson" TEXT NOT NULL CHECK(length("settingsJson") <= 4000),
            "state" TEXT NOT NULL DEFAULT 'pending' CHECK("state" IN ('pending', 'running', 'done', 'failed')),
            "findingsJson" TEXT CHECK("findingsJson" IS NULL OR length("findingsJson") <= 200000),
            "framesRead" INTEGER,
            "elapsedMs" INTEGER,
            "error" TEXT CHECK("error" IS NULL OR length("error") <= 500),
            "createdByUserId" TEXT,
            "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "finishedAt" DATETIME,
            FOREIGN KEY ("mediaId") REFERENCES "Media" ("id") ON DELETE CASCADE,
            FOREIGN KEY ("createdByUserId") REFERENCES "User" ("id") ON DELETE SET NULL,
            UNIQUE ("mediaId", "side")
        );

        CREATE TABLE IF NOT EXISTS "OcrTuneRun" (
            "id" TEXT NOT NULL PRIMARY KEY,
            "state" TEXT NOT NULL DEFAULT 'pending' CHECK("state" IN ('pending', 'running', 'done', 'failed', 'cancelled')),
            "mode" TEXT NOT NULL CHECK("mode" IN ('quick', 'thorough')),
            "costWeight" TEXT NOT NULL CHECK("costWeight" IN ('low', 'medium', 'high')),
            "stage" TEXT CHECK("stage" IS NULL OR length("stage") <= 200),
            "progress" REAL NOT NULL DEFAULT 0 CHECK("progress" BETWEEN 0 AND 1),
            "resultJson" TEXT CHECK("resultJson" IS NULL OR length("resultJson") <= 2000000),
            "error" TEXT CHECK("error" IS NULL OR length("error") <= 500),
            "createdByUserId" TEXT,
            "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "finishedAt" DATETIME,
            FOREIGN KEY ("createdByUserId") REFERENCES "User" ("id") ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS "idx_OcrTuneRun_createdAt" ON "OcrTuneRun" ("createdAt");
    `);
}
