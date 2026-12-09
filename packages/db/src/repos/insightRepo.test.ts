import Database from "better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { initializeDatabase } from "../init.js";

/**
 * Insights (§14i): the aggregates a snapshot is made of, and the rows the page reads back.
 *
 * What matters is that every figure counts the grid's own population -- the person's libraries
 * in the room, listable, not hidden by them -- so a number on the page opens a set of that size.
 */

vi.mock("../db", async () => {
    const BetterSqlite3 = (await import("better-sqlite3")).default;
    const instance = new BetterSqlite3(":memory:");
    instance.pragma("foreign_keys = ON");

    return { db: instance, getDb: () => instance };
});

const insightRepo = await import("./insightRepo.js");
const tagRepo = await import("./tagRepo.js");
const { db: sharedDb } = await import("../db.js");

const db = sharedDb as unknown as Database.Database;
const THRESHOLDS = { watchedOften: 3, neverOpenedDays: 365, lovedUnseenDays: 180 };
const VIEWER = { userId: "u1", rootIds: ["rc"] };

const item = (
    id: string,
    patch: { rootId?: string; kind?: string; width?: number; height?: number; bytes?: number } = {}
): string => {
    db.prepare(
        `INSERT INTO "Media" ("id", "kind", "listable", "listRootId", "width", "height",
                              "durationMs", "listSize", "updatedAt")
         VALUES (?, ?, 1, ?, ?, ?, 1000, ?, CURRENT_TIMESTAMP)`
    ).run(
        id,
        patch.kind ?? "video",
        patch.rootId ?? "rc",
        patch.width ?? 1920,
        patch.height ?? 1080,
        patch.bytes ?? 100
    );

    return id;
};

const mark = (
    mediaId: string,
    patch: { rating?: number; watched?: boolean; views?: number; hidden?: boolean; user?: string }
): void => {
    db.prepare(
        `INSERT INTO "UserMedia" ("userId", "mediaId", "rating", "watchedAt", "lastViewedAt",
                                  "viewCount", "hidden", "updatedAt")
         VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`
    ).run(
        patch.user ?? "u1",
        mediaId,
        patch.rating ?? null,
        // A rating stamps `watchedAt` (`WATCHED`), as `setRating` does.
        patch.watched || patch.rating ? "2026-11-01 10:00:00" : null,
        patch.watched ? "2026-11-01 10:00:00" : null,
        patch.views ?? 0,
        patch.hidden ? 1 : null
    );
};

/** An original file for the item, modified at `savedAt` (SQLite datetime text, UTC). */
const file = (mediaId: string, savedAt: string, role = "original"): void => {
    const fileId = `${mediaId}-${role}`;

    db.prepare(
        `INSERT INTO "MediaFile" ("id", "rootId", "relPath", "size", "mtime", "lastSeenAt",
                                  "updatedAt")
         VALUES (?, 'rc', ?, 1, unixepoch(?) * 1000, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
    ).run(fileId, fileId, savedAt);
    db.prepare(
        `INSERT INTO "MediaFileLink" ("id", "mediaId", "fileId", "role") VALUES (?, ?, ?, ?)`
    ).run(fileId, mediaId, fileId, role);
};

const tag = (mediaId: string, tagId: string): void => {
    db.prepare(`INSERT INTO "MediaTag" ("id", "mediaId", "tagId") VALUES (?, ?, ?)`).run(
        `${mediaId}-${tagId}`,
        mediaId,
        tagId
    );
};

beforeEach(() => {
    db.pragma("foreign_keys = OFF");

    // A virtual table's shadow tables go with it, and may not be dropped on their own.
    const shadows = (
        db
            .prepare(`SELECT "name" FROM sqlite_master WHERE "sql" LIKE 'CREATE VIRTUAL TABLE%'`)
            .pluck()
            .all() as string[]
    ).map((name) => `${name}_`);

    for (const name of db
        .prepare(
            `SELECT "name" FROM sqlite_master WHERE "type" = 'table' AND "name" NOT LIKE 'sqlite_%'`
        )
        .pluck()
        .all() as string[]) {
        if (!shadows.some((prefix) => name.startsWith(prefix))) {
            db.exec(`DROP TABLE IF EXISTS "${name}"`);
        }
    }

    db.pragma("foreign_keys = ON");
    initializeDatabase(db);
    db.exec(`
        INSERT INTO "User" ("id", "email", "displayName", "password", "updatedAt") VALUES
            ('u1', 'u1@example.test', 'U1', 'x', CURRENT_TIMESTAMP),
            ('u2', 'u2@example.test', 'U2', 'x', CURRENT_TIMESTAMP);
        INSERT INTO "MediaRoot" ("id", "path", "label", "enabled", "domain", "updatedAt") VALUES
            ('rc', '/media/c', 'C', 1, 'cellar', CURRENT_TIMESTAMP),
            ('rc2', '/media/c2', 'C2', 1, 'cellar', CURRENT_TIMESTAMP);
    `);
});

describe("tagStats", () => {
    it("counts one person's items, ratings, unwatched and last view per tag", () => {
        const jane = tagRepo.ensureTag("cellar", "performer", "Jane", null);

        for (const [id, rating] of [
            ["a", 5],
            ["b", 4],
            ["c", null],
            ["d", 2],
        ] as const) {
            item(id);
            tag(id, jane);
            mark(id, { rating: rating ?? undefined, watched: id !== "c" });
        }

        db.prepare(
            `INSERT INTO "UserTag" ("userId", "tagId", "favorite", "updatedAt")
             VALUES ('u1', ?, 1, CURRENT_TIMESTAMP)`
        ).run(jane);

        const stats = insightRepo.tagStats(VIEWER, "cellar");

        expect(stats).toHaveLength(1);
        expect(stats[0]).toMatchObject({
            tagId: jane,
            name: "Jane",
            favorite: true,
            videos: 4,
            rated: 3,
            ratingSum: 11,
            ratedLow: 1,
            unwatched: 1,
            rated5: 1,
            rated4: 1,
            hearted: 0,
            lastViewedAt: "2026-11-01 10:00:00",
        });
    });

    it("counts what the person made of a tag's videos, all time and in the last month", () => {
        const jane = tagRepo.ensureTag("cellar", "performer", "Jane", null);
        const recent = `datetime('now', '-1 day')`;
        const old = `'2020-01-01 00:00:00'`;

        for (const id of ["v1", "v2"]) tag(item(id), jane);
        mark("v1", { watched: true });
        db.exec(`UPDATE "UserMedia" SET "lastViewedAt" = ${recent}, "favorite" = 1`);
        db.exec(
            `INSERT INTO "Clip" ("id", "mediaId", "userId", "startMs", "endMs", "createdAt", "updatedAt")
             VALUES ('c1', 'v1', 'u1', 0, 10, ${recent}, CURRENT_TIMESTAMP),
                    ('c2', 'v2', 'u1', 0, 10, ${old}, CURRENT_TIMESTAMP),
                    ('theirs', 'v2', 'u2', 0, 10, ${recent}, CURRENT_TIMESTAMP);
             INSERT INTO "Artifact" ("id", "mediaId", "kind", "relPath", "createdByUserId", "generatedAt")
             VALUES ('a1', 'v2', 'capture', 'x.jpg', 'u1', ${old});
             INSERT INTO "Playlist" ("id", "ownerId", "domain", "name", "updatedAt")
             VALUES ('pl', 'u1', 'cellar', 'Mine', CURRENT_TIMESTAMP);
             INSERT INTO "PlaylistItem" ("id", "playlistId", "mediaId", "position", "addedAt")
             VALUES ('pi', 'pl', 'v1', 0, ${recent});
             INSERT INTO "Reel" ("id", "ownerId", "domain", "name", "updatedAt")
             VALUES ('rl', 'u1', 'cellar', 'Reel', CURRENT_TIMESTAMP);
             INSERT INTO "ReelItem" ("id", "reelId", "clipId", "position", "addedAt")
             VALUES ('ri', 'rl', 'c2', 0, ${old});
             UPDATE "UserMedia" SET "rating" = 5, "ratedAt" = ${recent}, "favoritedAt" = ${recent}
              WHERE "mediaId" = 'v1';
             INSERT INTO "UserMedia" ("userId", "mediaId", "rating", "ratedAt", "watchedAt",
                                      "favorite", "favoritedAt", "updatedAt")
             VALUES ('u1', 'v2', 4, ${old}, ${old}, 1, ${old}, CURRENT_TIMESTAMP);`
        );

        // Another person's clip is theirs, and dated work only counts as recent inside the window
        // -- a rating and a heart by their own dates.
        expect(insightRepo.tagStats(VIEWER, "cellar")[0]).toMatchObject({
            recentRatedHigh: 1,
            recentHearted: 1,
            hearted: 2,
            clips: 2,
            captures: 1,
            listed: 2,
            recentWatched: 1,
            recentClips: 1,
            recentCaptures: 0,
            recentListed: 1,
        });
    });

    it("leaves out hidden items, other libraries, other rooms and other people's marks", () => {
        const jane = tagRepo.ensureTag("cellar", "performer", "Jane", null);
        const gamer = tagRepo.ensureTag("games", "performer", "Jane", null);

        tag(item("seen"), jane);
        tag(item("hidden"), jane);
        mark("hidden", { hidden: true });
        tag(item("elsewhere", { rootId: "rc2" }), jane);
        mark("seen", { rating: 1, user: "u2" });
        tag("seen", gamer);

        const stats = insightRepo.tagStats(VIEWER, "cellar");

        expect(stats.map((row) => [row.name, row.videos, row.rated])).toEqual([["Jane", 1, 0]]);
    });
});

describe("inventoryGroups", () => {
    it("counts ratings, watched, performers, the cull and the backlog in one pass", () => {
        const jane = tagRepo.ensureTag("cellar", "performer", "Jane", null);

        item("uhd", { width: 3840, height: 2160, bytes: 1000 });
        item("vertical", { width: 1080, height: 1920 });
        item("photo", { kind: "image", width: 640, height: 480 });
        tag("uhd", jane);
        mark("uhd", { rating: 2, watched: true });
        mark("vertical", { views: 4, watched: true });
        // Never opened goes by the file's date, not the date the catalogue added the item.
        file("photo", "2020-01-01 00:00:00");
        db.exec(`UPDATE "Media" SET "addedAt" = '2020-01-01 00:00:00' WHERE "id" = 'vertical'`);

        const groups = insightRepo.inventoryGroups(VIEWER, THRESHOLDS);
        const total = (field: keyof (typeof groups)[number]): number =>
            groups.reduce((sum, group) => sum + Number(group[field]), 0);

        expect(total("items")).toBe(3);
        expect(total("rating2")).toBe(1);
        expect(total("watched")).toBe(2);
        expect(total("withPerformer")).toBe(1);
        expect(total("watchedOftenUnrated")).toBe(1);
        expect(total("neverOpened")).toBe(1);
        expect([total("cullItems"), total("cullBytes")]).toEqual([1, 1000]);
        expect([total("unwatched"), total("lovedUnseen")]).toEqual([1, 0]);
        expect(
            groups
                .filter((group) => group.kind === "video")
                .map((group) => group.resolution)
                .sort()
        ).toEqual(["1080", "2160"]);
    });
});

describe("topItems", () => {
    it("lists the first few of each item list in its order", () => {
        item("small", { bytes: 10 });
        item("big", { bytes: 900 });
        item("seen", { bytes: 5000 });
        mark("seen", { watched: true, views: 5 });
        mark("small", { views: 2, watched: true });

        const ids = (list: Parameters<typeof insightRepo.topItems>[1]) =>
            insightRepo.topItems(VIEWER, list, THRESHOLDS, 5).map((row) => row.mediaId);

        expect(ids("largestUnwatched")).toEqual(["big"]);
        expect(ids("watchedOftenUnrated")).toEqual(["seen"]);
    });
});

describe("videos only", () => {
    it("leaves photos out of a tag's figures and the item lists, but keeps the tag", () => {
        const jane = tagRepo.ensureTag("cellar", "performer", "Jane", null);

        tag(item("clip"), jane);
        tag(item("still", { kind: "image", bytes: 99999 }), jane);
        mark("still", { rating: 1, views: 9 });

        expect(
            insightRepo
                .tagStats(VIEWER, "cellar")
                .map((row) => [row.videos, row.rated, row.unwatched, row.rated5])
        ).toEqual([[1, 0, 1, 0]]);
        expect(
            insightRepo.topItems(VIEWER, "largestUnwatched", THRESHOLDS, 5).map((r) => r.mediaId)
        ).toEqual(["clip"]);
        expect(
            insightRepo.topItems(VIEWER, "watchedOftenUnrated", THRESHOLDS, 5).map((r) => r.mediaId)
        ).toEqual([]);
    });
});

describe("pairStats", () => {
    it("counts two performers' shared items and their ratings, each pair once", () => {
        const jane = tagRepo.ensureTag("cellar", "performer", "Jane", null);
        const joan = tagRepo.ensureTag("cellar", "performer", "Joan", null);

        for (const id of ["p1", "p2"]) {
            item(id);
            tag(id, jane);
            tag(id, joan);
        }

        mark("p1", { rating: 5 });

        const [a, b] = [jane, joan].sort();

        expect(insightRepo.pairStats(VIEWER, "cellar")).toEqual([
            { a, b, videos: 2, rated: 1, ratingSum: 5, high: 1 },
        ]);
    });
});

describe("savedByMonth and recordedByYear", () => {
    it("counts items by their file's date, the earliest original, companions aside", () => {
        item("a");
        item("b");
        item("c");
        file("a", "2023-12-05 10:00:00");
        file("b", "2023-12-20 10:00:00");
        file("b", "2019-01-01 00:00:00", "companion");
        file("c", "2024-03-01 10:00:00");
        // Catalogued all at once, which is what the file's date is for.
        db.exec(`UPDATE "Media" SET "addedAt" = '2026-09-01 00:00:00'`);

        expect(insightRepo.savedByMonth(VIEWER)).toEqual([
            { key: "2023-12", count: 2 },
            { key: "2024-03", count: 1 },
        ]);
    });

    it("counts items by the year they were recorded, undated left out", () => {
        item("a");
        item("b");
        item("c");
        db.exec(`UPDATE "Media" SET "capturedAt" = '2021-06-01 12:00:00' WHERE "id" IN ('a', 'b')`);

        expect(insightRepo.recordedByYear(VIEWER)).toEqual([{ key: "2021", count: 2 }]);
    });
});

describe("keywordStats", () => {
    it("counts a keyword's videos and ratings, the person's private keywords included", () => {
        const outdoor = tagRepo.ensureTag("cellar", "tag", "Outdoor", null);
        const mine = tagRepo.ensureTag("cellar", "tag", "Mine", "u1");
        const theirs = tagRepo.ensureTag("cellar", "tag", "Theirs", "u2");
        const ownTag = (mediaId: string, tagId: string, userId: string): void => {
            db.prepare(
                `INSERT INTO "MediaTag" ("id", "mediaId", "tagId", "userId") VALUES (?, ?, ?, ?)`
            ).run(`${mediaId}-${tagId}`, mediaId, tagId, userId);
        };

        item("k1");
        item("k2");
        item("k3", { kind: "image" });
        tag("k1", outdoor);
        tag("k2", outdoor);
        tag("k3", outdoor);
        ownTag("k1", mine, "u1");
        ownTag("k1", theirs, "u2");
        mark("k1", { rating: 5 });

        const rows = insightRepo
            .keywordStats(VIEWER, "cellar")
            .sort((a, b) => a.name.localeCompare(b.name));

        expect(rows).toEqual([
            { tagId: mine, name: "Mine", videos: 1, rated: 1, ratingSum: 5 },
            { tagId: outdoor, name: "Outdoor", videos: 2, rated: 1, ratingSum: 5 },
        ]);
    });
});

describe("untaggedMentions", () => {
    it("counts videos that name a tag without carrying it, refusals and photos left out", () => {
        const jane = tagRepo.ensureTag("cellar", "performer", "Jane", null);

        for (const id of ["named", "tagged", "refused", "photo"]) {
            item(id, { kind: id === "photo" ? "image" : "video" });
            db.prepare(
                `INSERT INTO "MediaMention" ("mediaId", "tagId", "field") VALUES (?, ?, 'filename')`
            ).run(id, jane);
        }

        tag("tagged", jane);
        db.prepare(
            `INSERT INTO "ItemRefusal" ("mediaId", "tagId", "decidedByUserId")
             VALUES ('refused', ?, 'u1')`
        ).run(jane);

        expect(insightRepo.untaggedMentions(VIEWER, "cellar")).toEqual(
            new Map([[jane, { name: "Jane", favorite: false, n: 1 }]])
        );
    });
});

describe("how videos came by their names", () => {
    const tagFrom = (mediaId: string, tagId: string, source: string, at: string): void => {
        db.prepare(
            `INSERT INTO "MediaTag" ("id", "mediaId", "tagId", "source", "createdAt")
             VALUES (?, ?, ?, ?, ?)`
        ).run(`${mediaId}-${tagId}`, mediaId, tagId, source, at);
    };

    /** A person's press that tagged it, made by confirming a face match or a name on screen. */
    const confirmed = (mediaId: string, tagId: string, by: "face" | "onScreen"): void => {
        const batchId = `batch-${mediaId}`;

        db.prepare(
            `INSERT INTO "TagBatch" ("id", "userId", "summary", "mediaCount") VALUES (?, 'u1', 's', 1)`
        ).run(batchId);
        db.prepare(
            `INSERT INTO "MediaTag" ("id", "mediaId", "tagId", "source", "batchId", "createdAt")
             VALUES (?, ?, ?, 'user', ?, '2026-01-01 00:00:00')`
        ).run(`${mediaId}-${tagId}`, mediaId, tagId, batchId);

        if (by === "face") {
            db.prepare(
                `INSERT INTO "FaceDecision" ("id", "actor", "userId", "verdict", "tagId", "surface",
                                             "tagBatchId")
                 VALUES (?, 'user', 'u1', 'is', ?, 'review', ?)`
            ).run(`decision-${mediaId}`, tagId, batchId);
        } else {
            db.prepare(
                `INSERT INTO "OcrTagMatch" ("id", "textNorm", "tagId", "kind", "matchedText", "score",
                                            "state", "batchId")
                 VALUES (?, ?, ?, 'exact', 'x', 1, 'accepted', ?)`
            ).run(`match-${mediaId}`, `text ${mediaId}`, tagId, batchId);
        }
    };

    it("counts each video by the source of its first performer tag", () => {
        const jane = tagRepo.ensureTag("cellar", "performer", "Jane", null);
        const joan = tagRepo.ensureTag("cellar", "performer", "Joan", null);
        const keyword = tagRepo.ensureTag("cellar", "tag", "Beach", null);

        for (const id of ["byFace", "byHand", "byFile", "keywordOnly", "photo"]) {
            item(id, { kind: id === "photo" ? "image" : "video" });
        }

        // Matched by a face first, agreed with by a person later: the face named it.
        tagFrom("byFace", jane, "ai", "2026-01-01 00:00:00");
        tagFrom("byFace", joan, "user", "2026-02-01 00:00:00");
        tagFrom("byHand", jane, "user", "2026-01-01 00:00:00");
        tagFrom("byFile", jane, "scraper", "2026-01-01 00:00:00");
        tagFrom("keywordOnly", keyword, "user", "2026-01-01 00:00:00");
        tagFrom("photo", jane, "user", "2026-01-01 00:00:00");

        expect(new Map(insightRepo.nameOrigins(VIEWER).map((row) => [row.key, row.count]))).toEqual(
            new Map([
                ["face", 1],
                ["hand", 1],
                ["filename", 1],
            ])
        );
    });

    it("counts a suggestion a person confirmed for what suggested it, not for their hand", () => {
        const jane = tagRepo.ensureTag("cellar", "performer", "Jane", null);

        for (const id of ["faceYes", "screenYes", "typed"]) item(id);

        confirmed("faceYes", jane, "face");
        confirmed("screenYes", jane, "onScreen");
        tagFrom("typed", jane, "user", "2026-01-01 00:00:00");

        expect(new Map(insightRepo.nameOrigins(VIEWER).map((row) => [row.key, row.count]))).toEqual(
            new Map([
                ["faceConfirmed", 1],
                ["onScreenConfirmed", 1],
                ["hand", 1],
            ])
        );
    });

    it("counts a video only named, not refused, as named only, with the keywords", () => {
        const jane = tagRepo.ensureTag("cellar", "performer", "Jane", null);
        const keyword = tagRepo.ensureTag("cellar", "tag", "Beach", null);

        for (const id of ["named", "refused", "tagged", "plain"]) {
            item(id);
        }

        for (const id of ["named", "refused", "tagged"]) {
            db.prepare(
                `INSERT INTO "MediaMention" ("mediaId", "tagId", "field") VALUES (?, ?, 'filename')`
            ).run(id, jane);
        }

        tag("tagged", jane);
        tag("plain", keyword);
        db.prepare(
            `INSERT INTO "ItemRefusal" ("mediaId", "tagId", "decidedByUserId")
             VALUES ('refused', ?, 'u1')`
        ).run(jane);

        const groups = insightRepo.inventoryGroups(VIEWER, THRESHOLDS);
        const total = (field: keyof (typeof groups)[number]): number =>
            groups.reduce((sum, group) => sum + Number(group[field]), 0);

        expect([total("namedOnly"), total("withPerformer"), total("withKeyword")]).toEqual([
            1, 1, 1,
        ]);
    });
});

describe("the funnel and the disk", () => {
    it("counts hearts, clips and bytes by rating", () => {
        item("loved", { bytes: 10 });
        item("middling", { bytes: 20 });
        item("unrated", { bytes: 40 });
        mark("loved", { rating: 5 });
        mark("middling", { rating: 3 });
        db.exec(`UPDATE "UserMedia" SET "favorite" = 1 WHERE "mediaId" = 'loved'`);
        db.prepare(
            `INSERT INTO "Clip" ("id", "userId", "mediaId", "startMs", "endMs", "updatedAt")
             VALUES ('c1', 'u1', 'loved', 0, 1000, CURRENT_TIMESTAMP)`
        ).run();

        const groups = insightRepo.inventoryGroups(VIEWER, THRESHOLDS);
        const total = (field: keyof (typeof groups)[number]): number =>
            groups.reduce((sum, group) => sum + Number(group[field]), 0);

        expect([total("hearted"), total("clipped")]).toEqual([1, 1]);
        expect([total("highBytes"), total("midBytes"), total("unratedBytes")]).toEqual([
            10, 20, 40,
        ]);
    });
});

describe("savedByDay", () => {
    it("counts videos by the UTC day their file was saved, photos left out", () => {
        item("a");
        item("b");
        item("photo", { kind: "image" });
        file("a", "2026-03-02 23:30:00");
        file("b", "2026-03-02 01:00:00");
        file("photo", "2026-03-02 01:00:00");

        expect(insightRepo.savedByDay(VIEWER)).toEqual([{ key: "2026-03-02", count: 2 }]);
    });
});

describe("snapshots and dismissals", () => {
    it("keeps one snapshot per person per room, replaced whole", () => {
        insightRepo.saveSnapshot("u1", "cellar", "{}");
        insightRepo.saveSnapshot("u1", "cellar", '{"v":2}');
        insightRepo.saveSnapshot("u1", "games", "{}");

        expect(insightRepo.findSnapshot("u1", "cellar")?.payloadJson).toBe('{"v":2}');

        insightRepo.dropSnapshotsExcept("u1", ["cellar"]);

        expect(insightRepo.findSnapshot("u1", "games")).toBeUndefined();
        expect(insightRepo.findSnapshot("u1", "cellar")).toBeDefined();
    });

    it("puts an entry away per list, and brings it back", () => {
        const jane = tagRepo.ensureTag("cellar", "performer", "Jane", null);

        insightRepo.dismiss("u1", "ratedNotFavorite", jane);
        insightRepo.dismiss("u1", "ratedNotFavorite", jane);

        expect(insightRepo.dismissedKeys("u1")).toEqual(new Set([`ratedNotFavorite:${jane}`]));
        expect(insightRepo.dismissedKeys("u2")).toEqual(new Set());

        insightRepo.undismiss("u1", "ratedNotFavorite", jane);

        expect(insightRepo.dismissedKeys("u1")).toEqual(new Set());
    });

    it("lists what was put away with the tag's name and room, for bringing back", () => {
        const jane = tagRepo.ensureTag("cellar", "performer", "Jane", null);

        insightRepo.dismiss("u1", "lowRated", jane);

        expect(insightRepo.dismissals("u1")).toEqual([
            { list: "lowRated", tagId: jane, name: "Jane", ownerId: null, domain: "cellar" },
        ]);
        expect(insightRepo.dismissals("u2")).toEqual([]);
    });
});
