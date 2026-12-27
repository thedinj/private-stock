import type { Database } from "better-sqlite3";

/** Frames read ahead for tags' pages (§6 "Prints are read ahead"), filled by the worker. */
export function up(db: Database): void {
    db.exec(`
        CREATE TABLE IF NOT EXISTS "PrintFrame" (
            "mediaId" TEXT NOT NULL REFERENCES "Media" ("id") ON DELETE CASCADE,
            "kind" TEXT NOT NULL CHECK("kind" IN ('face', 'clip')),
            "foundAtMs" INTEGER NOT NULL,
            "atMs" INTEGER NOT NULL,
            "relPath" TEXT CHECK("relPath" IS NULL OR length("relPath") <= 300),
            "size" INTEGER NOT NULL,
            "mtime" INTEGER NOT NULL,
            "generatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY ("mediaId", "kind", "foundAtMs")
        ) WITHOUT ROWID;
    `);
}

export function down(db: Database): void {
    db.exec(`DROP TABLE IF EXISTS "PrintFrame";`);
}
