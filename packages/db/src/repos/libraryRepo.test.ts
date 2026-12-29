import Database from "better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { rowidShuffleParams, type LibraryQuery } from "@private-stock/core";

import { initializeDatabase } from "../init.js";
import type { BrowseOptions } from "./tagRepo.js";

/**
 * The library's query, read by clips and stills (§14e "What a kind is").
 *
 * The claims that fail silently if wrong: a clip answers a tag filter with its own tags and a
 * still with its video's; a filter a kind cannot answer leaves that kind out rather than being
 * ignored for it; and only the viewer's own rows are ever listed.
 */

let db: Database.Database;

vi.mock("../db", async () => {
    const BetterSqlite3 = (await import("better-sqlite3")).default;
    const instance = new BetterSqlite3(":memory:");
    instance.pragma("foreign_keys = ON");

    return { db: instance, getDb: () => instance };
});

const clipRepo = await import("./clipRepo.js");
const clipTagRepo = await import("./clipTagRepo.js");
const tagKeywordRepo = await import("./tagKeywordRepo.js");
const tagRepo = await import("./tagRepo.js");
const libraryRepo = await import("./libraryRepo.js");
const { db: sharedDb } = await import("../db.js");

const ROOT = "aaaaaaaa-0000-4000-8000-000000000000";
const USER = "bbbbbbbb-0000-4000-8000-000000000000";
const FRIEND = "bbbbbbbb-0000-4000-8000-000000000001";

const addMedia = (id: string): string => {
    db.prepare(
        `INSERT INTO "Media" ("id", "kind", "title", "durationMs", "updatedAt")
         VALUES (?, 'video', ?, 600000, CURRENT_TIMESTAMP)`
    ).run(id, id);
    db.prepare(
        `INSERT INTO "MediaFile"
             ("id", "rootId", "relPath", "size", "mtime", "lastSeenAt", "updatedAt")
         VALUES (?, ?, ?, 1024, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
    ).run(`f-${id}`, ROOT, `${id}.mp4`);
    db.prepare(
        `INSERT INTO "MediaFileLink" ("id", "mediaId", "fileId", "role")
         VALUES (?, ?, ?, 'original')`
    ).run(`l-${id}`, id, `f-${id}`);

    return id;
};

let sequence = 0;

const newClip = (mediaId: string, userId = USER): string =>
    clipRepo.create({
        mediaId,
        userId,
        startMs: (sequence += 1) * 1_000,
        endMs: sequence * 1_000 + 5_000,
        label: null,
        speed: null,
    });

const publicTag = (name: string, kind = "tag"): string =>
    tagRepo.ensureTag("cellar", kind, name, null, USER);

const tagMedia = (mediaId: string, tagId: string, owner: string | null = null): void =>
    tagRepo.assign({ mediaId, tagId, userId: owner, createdById: USER });

beforeEach(() => {
    db = sharedDb as Database.Database;
    db.pragma("foreign_keys = OFF");

    const virtualPrefixes = (
        db
            .prepare(
                `SELECT "name" FROM sqlite_master
                  WHERE "type" = 'table' AND "sql" LIKE 'CREATE VIRTUAL TABLE%'`
            )
            .all() as { name: string }[]
    ).map((row) => `${row.name}_`);

    for (const table of (
        db
            .prepare(
                `SELECT "name" FROM sqlite_master
                  WHERE "type" = 'table' AND "name" NOT LIKE 'sqlite_%'`
            )
            .all() as { name: string }[]
    ).filter((row) => !virtualPrefixes.some((prefix) => row.name.startsWith(prefix)))) {
        db.exec(`DROP TABLE IF EXISTS "${table.name}"`);
    }

    db.pragma("foreign_keys = ON");
    initializeDatabase(db);

    db.prepare(
        `INSERT INTO "MediaRoot" ("id", "path", "label", "enabled", "writable", "updatedAt")
         VALUES (?, '/media/videos', 'Lib', 1, 1, CURRENT_TIMESTAMP)`
    ).run(ROOT);

    for (const [id, email, name] of [
        [USER, "a@b.c", "Curator"],
        [FRIEND, "d@e.f", "Friend"],
    ]) {
        db.prepare(
            `INSERT INTO "User" ("id", "email", "displayName", "password", "scopes", "updatedAt")
             VALUES (?, ?, ?, 'x', '', CURRENT_TIMESTAMP)`
        ).run(id, email, name);
    }
});

let ordinal = 0;

const newStill = (mediaId: string, userId = USER): string => {
    const id = `still-${(ordinal += 1)}`;

    db.prepare(
        `INSERT INTO "Artifact"
             ("id", "mediaId", "kind", "ordinal", "relPath", "width", "height", "source",
              "createdByUserId")
         VALUES (?, ?, 'capture', ?, ?, 1920, 1080, 'user', ?)`
    ).run(id, mediaId, ordinal, `captures/${id}.jpg`, userId);

    return id;
};

const scope = { userId: USER, accessibleRootIds: null };

const listed = (
    query: Partial<LibraryQuery>,
    types: ("clip" | "capture")[] = ["clip", "capture"]
) =>
    libraryRepo
        .smallKeys(
            { kind: "all", sort: "addedAt", limit: 60, page: 0, ...query } as LibraryQuery,
            scope,
            "addedAt",
            types
        )
        .map((row) => row.id)
        .sort();

describe("the library's query, read by clips and stills", () => {
    it("lists only the viewer's own", () => {
        addMedia("a");
        const mine = newClip("a");
        const still = newStill("a");
        newClip("a", FRIEND);
        newStill("a", FRIEND);

        expect(listed({})).toEqual([mine, still].sort());
    });

    it("reads a clip's own tags and a still's video's", () => {
        addMedia("a");
        addMedia("b");
        const mia = publicTag("Mia", "performer");
        const tagged = newClip("a");
        const untagged = newClip("a");
        const fromTaggedVideo = newStill("a");
        newStill("b");
        clipTagRepo.assign({ clipId: tagged, tagId: mia });
        tagMedia("a", mia);

        expect(listed({ tags: [mia] })).toEqual([fromTaggedVideo, tagged].sort());
        // Widened, the clip of a tagged video matches too.
        expect(listed({ tags: [mia], orVideo: [mia] }, ["clip"])).toEqual(
            [tagged, untagged].sort()
        );
    });

    it("finds a keyword on the performer a clip carries, and on a still's video's", () => {
        addMedia("a");
        const mia = publicTag("Mia", "performer");
        const red = publicTag("Redhead");
        const retired = publicTag("Retired");
        const ofMia = newClip("a");
        const other = newClip("a");
        const own = newClip("a");
        const still = newStill("a");
        clipTagRepo.assign({ clipId: ofMia, tagId: mia });
        clipTagRepo.assign({ clipId: own, tagId: red });
        tagMedia("a", mia);
        tagKeywordRepo.add([mia], red, USER);

        expect(listed({ tags: [red] })).toEqual([own]);
        expect(listed({ tags: [red], keywordsOn: "anywhere" })).toEqual([ofMia, own, still].sort());
        expect(listed({ tags: [red], keywordsOn: "carriers" })).toEqual([ofMia, still].sort());
        expect(listed({ tags: [red, retired], keywordsOn: "carriers" })).toEqual([]);
        expect(listed({ notTags: [red], keywordsOn: "anywhere" })).toEqual([other]);
        // "Or its video" takes the video's performers as well.
        expect(listed({ tags: [red], keywordsOn: "carriers", orVideo: [red] }, ["clip"])).toEqual(
            [ofMia, other, own].sort()
        );
        expect(
            listed({
                keywordsOn: "carriers",
                groups: [{ match: "any", facet: "tag", rules: [{ t: "tag", id: red }] }],
            })
        ).toEqual([ofMia, still].sort());
        expect(
            listed({
                groups: [
                    {
                        match: "all",
                        rules: [{ t: "described", kind: "performer", ids: [red], match: "all" }],
                    },
                ],
            })
        ).toEqual([ofMia, still].sort());
        // By name, in the search box: the clip and the still of a performer so tagged.
        expect(listed({ search: "redhead" })).toEqual([ofMia, still].sort());
        expect(listed({ search: "redhead", searchIn: "items" })).toEqual([]);
    });

    it("counts a clip's own tags of a facet and a still's video's", () => {
        addMedia("a");
        addMedia("b");
        const mia = publicTag("Mia", "performer");
        const zoe = publicTag("Zoe", "performer");
        const two = newClip("b");
        const one = newClip("b");
        const none = newClip("b");
        const stillOfTwo = newStill("a");
        const stillOfNone = newStill("b");
        clipTagRepo.assign({ clipId: two, tagId: mia });
        clipTagRepo.assign({ clipId: two, tagId: zoe });
        clipTagRepo.assign({ clipId: one, tagId: mia });
        tagMedia("a", mia);
        tagMedia("a", zoe);

        const count = (min?: number, max?: number) =>
            listed({
                groups: [{ match: "all", rules: [{ t: "tagCount", kind: "performer", min, max }] }],
            });

        expect(count(2)).toEqual([two, stillOfTwo].sort());
        expect(count(1, 1)).toEqual([one]);
        expect(count(undefined, 0)).toEqual([none, stillOfNone].sort());
    });

    it("rates clips and leaves stills out of a rating filter", () => {
        addMedia("a");
        const five = newClip("a");
        const none = newClip("a");
        newStill("a");
        clipRepo.setMarks([five], USER, { rating: 5, favorite: true });

        expect(listed({ minRating: 4 })).toEqual([five]);
        expect(listed({ favorite: "yes" })).toEqual([five]);
        expect(listed({ unrated: "yes" })).toEqual([none]);
        // The other way round leaves the still out too: it cannot carry either mark.
        expect(listed({ favorite: "no" })).toEqual([none]);
        expect(listed({ unrated: "no" })).toEqual([five]);
    });

    it("leaves both out of a filter only an item can answer", () => {
        addMedia("a");
        newClip("a");
        newStill("a");

        expect(listed({ watched: "yes" })).toEqual([]);
        expect(listed({ mentions: "x" })).toEqual([]);
        // Its video has one; the clip and the still themselves cannot, so neither way lists them.
        expect(listed({ hasClips: "yes" })).toEqual([]);
        expect(listed({ hasClips: "no" })).toEqual([]);
        expect(listed({ hasStills: "yes" })).toEqual([]);
        expect(listed({ hasStills: "no" })).toEqual([]);
    });

    it("reads a group's rules the same way", () => {
        addMedia("a");
        const loved = newClip("a");
        newClip("a");
        clipRepo.setMarks([loved], USER, { favorite: true });

        expect(
            listed(
                {
                    groups: [
                        {
                            match: "any",
                            rules: [{ t: "favorite" }, { t: "watched", value: "yes" }],
                        },
                    ],
                },
                ["clip"]
            )
        ).toEqual([loved]);
        expect(
            listed({ groups: [{ match: "none", rules: [{ t: "favorite" }] }] }, ["clip"])
        ).toHaveLength(1);
    });

    it("finds clips and stills by their own name or their video's title", () => {
        addMedia("Holiday");
        const named = clipRepo.create({
            mediaId: "Holiday",
            userId: USER,
            startMs: 0,
            endMs: 5_000,
            label: "Cannonball",
            speed: null,
        });
        // An unnamed clip shows its video's title and nothing else, so that is what finds it.
        const unnamed = newClip("Holiday");
        const still = newStill("Holiday");

        expect(listed({ search: "cannon" })).toEqual([named]);
        expect([...listed({ search: "holi" })].sort()).toEqual([named, unnamed, still].sort());
    });

    it("keeps a clip that is in no reel for 'not in a reel', and no still", () => {
        addMedia("a");
        const clip = newClip("a");
        newStill("a");

        expect(listed({ unusedOnly: true })).toEqual([clip]);
    });

    it("keys by run time for duration, and stills have none", () => {
        addMedia("a");
        newClip("a");
        newStill("a");

        const keys = libraryRepo
            .smallKeys(
                { kind: "all", sort: "duration", limit: 60, page: 0 } as LibraryQuery,
                scope,
                "duration",
                ["clip", "capture"]
            )
            .map((row) => [row.type, row.k]);

        expect(keys).toContainEqual(["clip", 5_000]);
        expect(keys).toContainEqual(["capture", null]);
    });

    it("sizes a clip by its share of its video's file and a still by its own (§14e)", () => {
        addMedia("a");
        // Ten minutes, 600 MB: a five-second clip covers 5 MB of it.
        db.prepare(
            `UPDATE "Media" SET "listSize" = 600000000, "width" = 1920, "height" = 1080
              WHERE "id" = 'a'`
        ).run();
        const clip = newClip("a");
        const still = newStill("a");
        db.prepare(`UPDATE "Artifact" SET "bytes" = 250000 WHERE "id" = ?`).run(still);

        const keysBy = (sort: "size" | "resolution") =>
            Object.fromEntries(
                libraryRepo
                    .smallKeys(
                        { kind: "all", sort, limit: 60, page: 0 } as LibraryQuery,
                        scope,
                        sort,
                        ["clip", "capture"]
                    )
                    .map((row) => [row.id, row.k])
            );

        expect(keysBy("size")).toEqual({ [clip]: 5_000_000, [still]: 250_000 });
        expect(keysBy("resolution")).toEqual({ [clip]: 1080, [still]: 1080 });
        // The size filter reads the same values: the clip is over 4 MB, the still is not.
        expect(listed({ minSizeMb: 4 })).toEqual([clip]);
    });
});

describe("the tag lists, with your clips counted", () => {
    const browse = (viewerId: string, filter: Partial<BrowseOptions> = {}) =>
        tagRepo.browseTags("cellar", null, {
            shuffle: rowidShuffleParams(1),
            kind: "tag",
            sort: "count",
            viewerId,
            rootIds: [ROOT],
            limit: 60,
            offset: 0,
            ...filter,
        }).rows;

    it("lists a tag only your clips carry, after the ones items carry", () => {
        addMedia("a");
        addMedia("b");
        const onItems = publicTag("pool");
        const onClipsOnly = publicTag("jumping");
        tagMedia("a", onItems);
        clipTagRepo.assign({ clipId: newClip("b"), tagId: onClipsOnly });

        expect(browse(USER).map((row) => [row.name, row.videoCount, row.clipCount])).toEqual([
            ["pool", 1, 0],
            ["jumping", 0, 1],
        ]);

        // Clips are neither videos nor photos to the filter.
        expect(browse(USER, { size: ["one"] }).map((row) => row.name)).toEqual(["pool"]);
        expect(browse(USER, { photos: "yes" })).toEqual([]);
        expect(browse(USER, { clips: "yes" }).map((row) => row.name)).toEqual(["jumping"]);
        expect(browse(USER, { clips: "no" }).map((row) => row.name)).toEqual(["pool"]);
    });

    it("counts a clip by its video's tags too, once, as the widened Clips tab finds it", () => {
        for (const id of ["a", "b", "c"]) addMedia(id);

        const mia = publicTag("Mia", "performer");
        const zoe = publicTag("Zoe", "performer");
        const mine = tagRepo.ensureTag("cellar", "tag", "mine", USER, USER);
        const both = newClip("a");

        newClip("a");
        newClip("a", FRIEND);
        tagMedia("a", mia);
        for (const id of ["b", "c"]) tagMedia(id, zoe);
        tagMedia("a", mine, USER);
        clipTagRepo.assign({ clipId: both, tagId: mia });
        clipTagRepo.assign({ clipId: newClip("c"), tagId: mia });

        // Mia is on fewer videos and more clips, so this is the clips' order and not the videos'.
        expect(
            browse(USER, { kind: "performer", sort: "clips" }).map((row) => [
                row.name,
                row.videoCount,
                row.clipCount,
            ])
        ).toEqual([
            ["Mia", 1, 3],
            ["Zoe", 2, 1],
        ]);
        expect(listed({ tags: [mia], orVideo: [mia] }, ["clip"])).toHaveLength(3);

        const viewer = { userId: USER, rootIds: [ROOT] };

        expect(tagRepo.countByKind(mia, viewer).clipCount).toBe(3);
        expect(tagRepo.countByKind(mine, viewer).clipCount).toBe(2);

        // A hidden video's clips are not in the Clips tab, so they are not counted either.
        db.prepare(
            `INSERT INTO "UserMedia" ("userId", "mediaId", "hidden", "updatedAt")
             VALUES (?, 'a', 1, CURRENT_TIMESTAMP)`
        ).run(USER);
        expect(listed({ tags: [mia], orVideo: [mia] }, ["clip"])).toHaveLength(1);
        expect(tagRepo.countByKind(mia, viewer).clipCount).toBe(1);
    });

    it("never counts somebody else's clips", () => {
        addMedia("a");
        clipTagRepo.assign({ clipId: newClip("a", FRIEND), tagId: publicTag("jumping") });

        expect(browse(USER)).toEqual([]);
        expect(browse(FRIEND).map((row) => row.clipCount)).toEqual([1]);
    });
});
