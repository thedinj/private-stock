import type { Database } from "better-sqlite3";

/**
 * Names alike (§5f "One person, two tags"): `SamePersonPair.kind` takes `names`, the fourth
 * detector. SQLite cannot change a CHECK, so the table is made again with its rows. The worker
 * replaces them at its next references run, and the decisions are a table of their own.
 */
const rebuild = (db: Database, table: string, keep: string): void => {
    db.exec(`
        CREATE TEMP TABLE "SamePersonPairKept" AS SELECT * FROM "SamePersonPair" WHERE ${keep};
        DROP TABLE "SamePersonPair";
        ${table}
        INSERT INTO "SamePersonPair" SELECT * FROM "SamePersonPairKept";
        DROP TABLE "SamePersonPairKept";
    `);
};

export function up(db: Database): void {
    rebuild(
        db,
        `CREATE TABLE IF NOT EXISTS "SamePersonPair" (
            "tagId" TEXT NOT NULL REFERENCES "Tag" ("id") ON DELETE CASCADE,
            "otherTagId" TEXT NOT NULL REFERENCES "Tag" ("id") ON DELETE CASCADE,
            "domain" TEXT NOT NULL CHECK(length("domain") BETWEEN 1 AND 32),
            "kind" TEXT NOT NULL CHECK("kind" IN ('faces', 'noOwnFace', 'onePerson', 'names')),
            "rank" INTEGER NOT NULL,
            "similarity" REAL,
            "items" INTEGER,
            "outOf" INTEGER,
            PRIMARY KEY ("tagId", "otherTagId")
        ) WITHOUT ROWID;`,
        "1"
    );
}

export function down(db: Database): void {
    rebuild(
        db,
        `CREATE TABLE IF NOT EXISTS "SamePersonPair" (
            "tagId" TEXT NOT NULL REFERENCES "Tag" ("id") ON DELETE CASCADE,
            "otherTagId" TEXT NOT NULL REFERENCES "Tag" ("id") ON DELETE CASCADE,
            "domain" TEXT NOT NULL CHECK(length("domain") BETWEEN 1 AND 32),
            "kind" TEXT NOT NULL CHECK("kind" IN ('faces', 'noOwnFace', 'onePerson')),
            "rank" INTEGER NOT NULL,
            "similarity" REAL,
            "items" INTEGER,
            "outOf" INTEGER,
            PRIMARY KEY ("tagId", "otherTagId")
        ) WITHOUT ROWID;`,
        `"kind" <> 'names'`
    );
}
