import Database from "better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { rowidShuffleParams } from "@private-stock/core";

import { initializeDatabase } from "../init.js";

/** What a tag page's prints are drawn from (§6 "A tag's prints"), against a real database. */

let db: Database.Database;

vi.mock("../db", async () => {
    const BetterSqlite3 = (await import("better-sqlite3")).default;
    const instance = new BetterSqlite3(":memory:");
    instance.pragma("foreign_keys = ON");

    return { db: instance, getDb: () => instance };
});

const tagRepo = await import("./tagRepo.js");
const tagKeywordRepo = await import("./tagKeywordRepo.js");
const clipRepo = await import("./clipRepo.js");
const tagPrintRepo = await import("./tagPrintRepo.js");
const { db: sharedDb } = await import("../db.js");

const ADA = "u-ada";
const BEN = "u-ben";
const VIEWER = { userId: ADA, rootIds: ["root"] };
const SHUFFLE = rowidShuffleParams(1);

let jane: string;

const item = (id: string, { kind = "video", root = "root", tags = [jane] } = {}): void => {
    db.prepare(
        `INSERT INTO "Media" ("id", "kind", "title", "listable", "listRootId", "updatedAt")
         VALUES (?, ?, ?, 1, ?, CURRENT_TIMESTAMP)`
    ).run(id, kind, id, root);

    for (const tagId of tags) {
        db.prepare(
            `INSERT INTO "MediaTag" ("id", "mediaId", "tagId", "source")
             VALUES (?, ?, ?, 'user')`
        ).run(`${id}-${tagId}`, id, tagId);
    }
};
const still = (id: string, mediaId: string, userId = ADA): void => {
    db.prepare(
        `INSERT INTO "Artifact" ("id", "mediaId", "kind", "ordinal", "relPath", "atMs", "source",
                                 "createdByUserId")
         VALUES (?, ?, 'capture', (SELECT count(*) + 1 FROM "Artifact"), ?, 4000, 'user', ?)`
    ).run(id, mediaId, `captures/${id}.webp`, userId);
};
const mark = (mediaId: string, column: "favorite" | "hidden" | "rating", value: number): void => {
    db.prepare(
        `INSERT INTO "UserMedia" ("userId", "mediaId", "${column}", "updatedAt")
         VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT ("userId", "mediaId") DO UPDATE SET "${column}" = excluded."${column}"`
    ).run(ADA, mediaId, value);
};
const face = (id: string, mediaId: string, tagId: string | null, h: number): void => {
    db.prepare(
        `INSERT INTO "Face" ("id", "mediaId", "vectorIndex", "atMs", "x", "y", "w", "h", "eyes",
                             "score", "tagId")
         VALUES (?, ?, (SELECT count(*) FROM "Face"), 1000, 0.4, 0.1, 0.2, ?, 40, 0.9, ?)`
    ).run(id, mediaId, h, tagId);
};
const picks = () =>
    tagPrintRepo
        .picks(jane, null, VIEWER, SHUFFLE, 50)
        .map((row) => `${row.source}:${row.id}`)
        .sort();

beforeEach(() => {
    db = sharedDb as unknown as Database.Database;
    initializeDatabase(db);
    db.exec(`
        DELETE FROM "Face"; DELETE FROM "ClipTag"; DELETE FROM "Clip"; DELETE FROM "Artifact";
        DELETE FROM "UserMedia"; DELETE FROM "MediaTag"; DELETE FROM "Tag"; DELETE FROM "Media";
        DELETE FROM "User";
    `);
    db.prepare(
        `INSERT INTO "User" ("id", "email", "displayName", "password", "updatedAt")
         VALUES (?, 'ada@example.test', 'Ada', 'x', CURRENT_TIMESTAMP),
                (?, 'ben@example.test', 'Ben', 'x', CURRENT_TIMESTAMP)`
    ).run(ADA, BEN);
    jane = tagRepo.ensureTag("cellar", "performer", "Jane", null);
});

describe("the viewer's picks", () => {
    it("are their own stills, clips and loved items of the tag, and nobody else's", () => {
        item("a");
        item("elsewhere", { tags: [] });
        still("mine", "a");
        still("bens", "a", BEN);
        still("untagged", "elsewhere");
        mark("a", "rating", 4);
        mark("elsewhere", "favorite", 1);

        const clip = clipRepo.create({
            mediaId: "a",
            userId: ADA,
            startMs: 1000,
            endMs: 2000,
            label: null,
            speed: null,
        });

        expect(picks()).toEqual([`clip:${clip}`, "loved:a", "still:mine"].sort());
    });

    it("count a loved item once, and leave out three stars", () => {
        item("a");
        item("b");
        mark("a", "rating", 5);
        mark("a", "favorite", 1);
        mark("b", "rating", 3);

        expect(picks()).toEqual(["loved:a"]);
    });

    it("include a clip tagged itself, though its video is not, and say so", () => {
        item("a", { tags: [] });

        const clip = clipRepo.create({
            mediaId: "a",
            userId: ADA,
            startMs: 1000,
            endMs: 2000,
            label: null,
            speed: null,
        });
        db.prepare(`INSERT INTO "ClipTag" ("id", "clipId", "tagId") VALUES ('ct', ?, ?)`).run(
            clip,
            jane
        );

        expect(tagPrintRepo.picks(jane, null, VIEWER, SHUFFLE, 50)).toEqual([
            { source: "clip", id: clip, mediaId: "a", atMs: 1000, tagged: 1 },
        ]);
    });

    it("leave out what the viewer hid or cannot reach", () => {
        item("hidden");
        item("away", { root: "other" });
        still("s1", "hidden");
        still("s2", "away");
        mark("hidden", "hidden", 1);

        expect(picks()).toEqual([]);
        expect(tagPrintRepo.others(jane, null, VIEWER, SHUFFLE, 50)).toEqual([]);
    });
});

describe("who a keyword is on", () => {
    it("lists those with something to show, and what the viewer thinks of them", () => {
        const john = tagRepo.ensureTag("cellar", "performer", "John", null);
        const nobody = tagRepo.ensureTag("cellar", "performer", "Nobody", null);
        const away = tagRepo.ensureTag("cellar", "performer", "Away", null);
        const pictured = tagRepo.ensureTag("cellar", "source", "Pictured", null);
        const tall = tagRepo.ensureTag("cellar", "tag", "Tall", null);

        tagKeywordRepo.add([jane, john, nobody, away, pictured], tall, null);
        item("a");
        item("b", { tags: [john] });
        item("c", { tags: [away], root: "other" });
        still("s", "a");
        db.prepare(
            `INSERT INTO "TagPicture" ("tagId", "source", "relPath", "smallRelPath",
                                       "cropX", "cropY", "cropW", "cropH")
             VALUES (?, 'user', 'tags/a.webp', 'tags/b.webp', 0, 0, 1, 1)`
        ).run(pictured);
        db.prepare(
            `INSERT INTO "UserTag" ("userId", "tagId", "favorite", "favoritedAt", "honored", "honoredAt",
                                    "updatedAt")
             VALUES (?, ?, 1, CURRENT_TIMESTAMP, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
        ).run(ADA, john);

        const rows = tagPrintRepo.carriers(tall, VIEWER, SHUFFLE);

        expect(rows.map((row) => row.name).sort()).toEqual(["Jane", "John", "Pictured"]);
        expect(rows.find((row) => row.id === jane)).toMatchObject({ honored: null, picked: 1 });
        expect(rows.find((row) => row.id === john)).toMatchObject({ honored: 1, picked: 0 });
    });
});

describe("the tag's items and faces", () => {
    it("lists videos before photographs", () => {
        item("photo", { kind: "image" });
        item("v1");
        item("v2");

        const ids = tagPrintRepo.others(jane, null, VIEWER, SHUFFLE, 50);

        expect(ids).toHaveLength(3);
        expect(ids[2]).toBe("photo");
    });

    it("finds only this performer's confirmed faces, the largest first", () => {
        item("a");
        item("b");
        face("small", "a", jane, 0.2);
        face("large", "a", jane, 0.5);
        face("nobody", "b", null, 0.9);

        expect(tagPrintRepo.facedItems(jane, VIEWER, SHUFFLE, 50)).toEqual(["a"]);
        expect(tagPrintRepo.facesOn(jane, ["a", "b"]).map((row) => row.h)).toEqual([0.5, 0.2]);
    });

    it("counts the library's performers on each item", () => {
        const john = tagRepo.ensureTag("cellar", "performer", "John", null);
        const beach = tagRepo.ensureTag("cellar", "tag", "Beach", null);

        item("solo", { tags: [jane, beach] });
        item("pair", { tags: [jane, john] });

        expect(tagPrintRepo.performerCounts(["solo", "pair"])).toEqual(
            new Map([
                ["solo", 1],
                ["pair", 2],
            ])
        );
    });
});
