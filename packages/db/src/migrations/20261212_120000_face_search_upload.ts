import type { Database } from "better-sqlite3";

/**
 * A face search from an uploaded picture (§14k "Utilities"): `FaceSearch.mediaId` becomes nullable.
 *
 * Every search so far was asked from an item -- a frame of it, or a person's faces in it -- and
 * belonged to that item, whose `faceSearch` job ran it. An uploaded picture belongs to no item: its
 * row has no `mediaId`, its bytes wait at `uploads/faces/<id>.jpg`, and one item-less job runs every
 * such search waiting.
 *
 * SQLite cannot drop NOT NULL in place, so the table is rebuilt. The CREATE text is the one in
 * `init.ts`, because the drift test compares what SQLite stored. Searches are scratch, kept a day,
 * so the rows are copied only so that a search open on somebody's screen survives the upgrade.
 */
const isNullable = (db: Database): boolean =>
    (
        db
            .prepare(`SELECT "notnull" FROM pragma_table_info('FaceSearch') WHERE "name" = ?`)
            .get("mediaId") as { notnull: number } | undefined
    )?.notnull === 0;

const COLUMNS = `"id", "mediaId", "atMs", "state", "resultJson", "error", "requestedByUserId",
    "requestedAt", "finishedAt", "fromFacesJson"`;

const INDEXES = `
        CREATE INDEX IF NOT EXISTS "idx_FaceSearch_media" ON "FaceSearch" ("mediaId", "state");
        CREATE INDEX IF NOT EXISTS "idx_FaceSearch_requestedAt" ON "FaceSearch" ("requestedAt");`;

const table = (name: string, mediaId: string): string => `
        CREATE TABLE "${name}" (
            "id" TEXT NOT NULL PRIMARY KEY,
            "mediaId" ${mediaId},
            "atMs" INTEGER NOT NULL,
            "state" TEXT NOT NULL DEFAULT 'pending' CHECK("state" IN ('pending', 'running', 'done', 'failed')),
            "resultJson" TEXT CHECK("resultJson" IS NULL OR length("resultJson") <= 400000),
            "error" TEXT CHECK("error" IS NULL OR length("error") <= 500),
            "requestedByUserId" TEXT,
            "requestedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "finishedAt" DATETIME,
            "fromFacesJson" TEXT CHECK("fromFacesJson" IS NULL OR length("fromFacesJson") <= 20000),
            FOREIGN KEY ("mediaId") REFERENCES "Media" ("id") ON DELETE CASCADE,
            FOREIGN KEY ("requestedByUserId") REFERENCES "User" ("id") ON DELETE SET NULL
        );`;

export function up(db: Database): void {
    if (isNullable(db)) {
        return;
    }

    db.exec(`
        ${table("FaceSearch_new", "TEXT")}
        INSERT INTO "FaceSearch_new" (${COLUMNS}) SELECT ${COLUMNS} FROM "FaceSearch";
        DROP TABLE "FaceSearch";
        ALTER TABLE "FaceSearch_new" RENAME TO "FaceSearch";
        ${INDEXES}
    `);
}

/** Back to NOT NULL: uploaded searches are dropped, as they would be within a day anyway. */
export function down(db: Database): void {
    if (!isNullable(db)) {
        return;
    }

    db.exec(`
        ${table("FaceSearch_old", "TEXT NOT NULL")}
        INSERT INTO "FaceSearch_old" (${COLUMNS})
            SELECT ${COLUMNS} FROM "FaceSearch" WHERE "mediaId" IS NOT NULL;
        DROP TABLE "FaceSearch";
        ALTER TABLE "FaceSearch_old" RENAME TO "FaceSearch";
        ${INDEXES}
    `);
}
