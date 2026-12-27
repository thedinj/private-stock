import Database from "better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { rowidShuffleParams } from "@private-stock/core";

import { initializeDatabase } from "../init.js";

/** Frames read ahead for tags' pages (§6 "Prints are read ahead"), against a real database. */

let db: Database.Database;

vi.mock("../db", async () => {
    const BetterSqlite3 = (await import("better-sqlite3")).default;
    const instance = new BetterSqlite3(":memory:");
    instance.pragma("foreign_keys = ON");

    return { db: instance, getDb: () => instance };
});

const tagRepo = await import("./tagRepo.js");
const printFrameRepo = await import("./printFrameRepo.js");
const { db: sharedDb } = await import("../db.js");

const VIEWER = { userId: "ada", rootIds: ["root"] };
const SHUFFLE = rowidShuffleParams(1);
const ORIGINAL = { size: 100, mtime: 5 };

let jane: string;

const video = (id: string): void => {
    db.prepare(
        `INSERT INTO "Media" ("id", "kind", "title", "listable", "listRootId", "updatedAt")
         VALUES (?, 'video', ?, 1, 'root', CURRENT_TIMESTAMP)`
    ).run(id, id);
    db.prepare(
        `INSERT INTO "MediaFile" ("id", "rootId", "relPath", "size", "mtime", "lastSeenAt", "updatedAt")
         VALUES (?, 'root', ?, 100, 5, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
    ).run(`${id}-file`, `${id}.mp4`);
    db.prepare(`INSERT INTO "MediaFileLink" ("id", "mediaId", "fileId") VALUES (?, ?, ?)`).run(
        `${id}-link`,
        id,
        `${id}-file`
    );
};
const face = (id: string, mediaId: string, h = 0.4): void => {
    db.prepare(
        `INSERT INTO "Face" ("id", "mediaId", "vectorIndex", "atMs", "x", "y", "w", "h", "eyes",
                             "score", "tagId")
         VALUES (?, ?, 0, 1000, 0.4, 0.1, 0.2, ?, 40, 0.9, ?)`
    ).run(id, mediaId, h, jane);
};
const ready = (mediaId: string, more = {}): void =>
    printFrameRepo.upsert({
        mediaId,
        kind: "face",
        foundAtMs: 1_000,
        atMs: 1_500,
        relPath: `prints/${mediaId}.webp`,
        ...ORIGINAL,
        ...more,
    });

beforeEach(() => {
    db = sharedDb as unknown as Database.Database;
    initializeDatabase(db);
    db.exec(`
        DELETE FROM "PrintFrame"; DELETE FROM "Face"; DELETE FROM "Clip"; DELETE FROM "UserMedia";
        DELETE FROM "MediaFileLink"; DELETE FROM "MediaFile"; DELETE FROM "Tag";
        DELETE FROM "Media"; DELETE FROM "MediaRoot"; DELETE FROM "User";
        INSERT INTO "MediaRoot" ("id", "path", "label", "updatedAt")
             VALUES ('root', '/media/root', 'Root', CURRENT_TIMESTAMP);
        INSERT INTO "User" ("id", "email", "displayName", "password", "updatedAt")
             VALUES ('ada', 'ada@example.test', 'Ada', 'x', CURRENT_TIMESTAMP);
    `);
    jane = tagRepo.ensureTag("cellar", "performer", "Jane", null);
    video("one");
    video("two");
    face("f1", "one");
    face("f2", "two");
});

describe("a performer's faces to read", () => {
    it("say which are ready and which are loved, without small ones and failures", () => {
        video("small");
        video("failed");
        face("f3", "small", 0.05);
        face("f4", "failed");
        ready("one");
        ready("failed", { relPath: null });
        db.exec(`INSERT INTO "UserMedia" ("userId", "mediaId", "rating", "updatedAt")
                      VALUES ('ada', 'two', 4, CURRENT_TIMESTAMP)`);

        const rows = printFrameRepo
            .facesFor(jane, 0.5, 0.15)
            .sort((a, b) => a.mediaId.localeCompare(b.mediaId));

        expect(rows).toMatchObject([
            { mediaId: "one", loved: 0, fileId: "one-file", ...ORIGINAL },
            { mediaId: "two", loved: 1, readyAt: null },
        ]);
        expect(Math.abs(rows[0]!.readyAt! - Date.now())).toBeLessThan(5_000);
        expect(printFrameRepo.performersWithFaces()).toEqual([jane]);
    });
});

describe("clips' openings", () => {
    it("are owed until read, one to a moment", () => {
        for (const id of ["c1", "c2"]) {
            db.prepare(
                `INSERT INTO "Clip" ("id", "mediaId", "userId", "startMs", "endMs", "updatedAt")
                 VALUES (?, 'one', 'ada', 2000, 4000, CURRENT_TIMESTAMP)`
            ).run(id);
        }

        expect(printFrameRepo.clipsOwed()).toMatchObject([{ mediaId: "one", atMs: 2_000 }]);

        ready("one", { kind: "clip", foundAtMs: 2_000 });
        expect(printFrameRepo.clipsOwed()).toEqual([]);
    });
});

describe("a ready frame", () => {
    it("is drawn only while its face is theirs and its item can be seen", () => {
        ready("one");
        const items = (rootIds = ["root"]) =>
            printFrameRepo.readyItems(jane, { ...VIEWER, rootIds }, SHUFFLE, 10);

        expect(items()).toEqual(["one"]);
        expect(items(["elsewhere"])).toEqual([]);

        db.exec(`UPDATE "Face" SET "tagId" = NULL WHERE "id" = 'f1'`);
        expect(items()).toEqual([]);
    });

    it("is found at its real moment, and not once the original is replaced", () => {
        ready("one");

        expect(printFrameRepo.fileAt("one", 1_500, ORIGINAL)).toBe("prints/one.webp");
        expect(printFrameRepo.fileAt("one", 1_000, ORIGINAL)).toBeUndefined();
        expect(printFrameRepo.fileAt("one", 1_500, { ...ORIGINAL, size: 101 })).toBeUndefined();
    });

    it("is stale once its face is taken back, its file replaced or its clip gone", () => {
        ready("one");
        ready("two");
        expect(printFrameRepo.stale()).toEqual([]);

        db.exec(`UPDATE "Face" SET "tagId" = NULL WHERE "id" = 'f1'`);
        db.exec(`UPDATE "MediaFile" SET "mtime" = 6 WHERE "id" = 'two-file'`);
        ready("one", { kind: "clip" });

        expect(
            printFrameRepo
                .stale()
                .map(({ mediaId, kind }) => `${mediaId}:${kind}`)
                .sort()
        ).toEqual(["one:clip", "one:face", "two:face"]);
    });
});
