import Database from "better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { rowidShuffleParams } from "@private-stock/core";

import { initializeDatabase } from "../init.js";

/**
 * Favourite tags (§6 "Favourite tags"), against a real database and two real accounts.
 *
 * Two people because the mark is one person's: Ada's favourite performer is nothing to Ben. The
 * rest is what happens to a mark when the tag under it changes -- merged, published onto an
 * existing name, made private, emptied, deleted -- because each of those used to be a plain
 * `DELETE FROM "Tag"` that a favourite would have silently gone with.
 */

let db: Database.Database;

vi.mock("../db", async () => {
    const BetterSqlite3 = (await import("better-sqlite3")).default;
    const instance = new BetterSqlite3(":memory:");
    instance.pragma("foreign_keys = ON");

    return { db: instance, getDb: () => instance };
});

const tagRepo = await import("./tagRepo.js");
const userTagRepo = await import("./userTagRepo.js");
const { db: sharedDb } = await import("../db.js");

const ADA = "u-ada";
const BEN = "u-ben";
const MEDIA = "m1";

beforeEach(() => {
    db = sharedDb as unknown as Database.Database;
    initializeDatabase(db);
    db.exec(`
        DELETE FROM "UserTag"; DELETE FROM "MediaTag"; DELETE FROM "TagAlias"; DELETE FROM "Tag";
        DELETE FROM "MediaFileLink"; DELETE FROM "MediaFile"; DELETE FROM "Media";
        DELETE FROM "MediaRoot"; DELETE FROM "User";
    `);
    db.prepare(
        `INSERT INTO "User" ("id", "email", "displayName", "password", "updatedAt")
         VALUES (?, 'ada@example.test', 'Ada', 'x', CURRENT_TIMESTAMP),
                (?, 'ben@example.test', 'Ben', 'x', CURRENT_TIMESTAMP)`
    ).run(ADA, BEN);
    db.prepare(
        `INSERT INTO "Media" ("id", "kind", "title", "listable", "listRootId", "updatedAt")
         VALUES (?, 'video', 'Test', 1, 'root', CURRENT_TIMESTAMP)`
    ).run(MEDIA);
});

/** A tag carried by the one item, so browsing can see it. */
const tagged = (kind: string, name: string, owner: string | null): string => {
    const tagId = tagRepo.ensureTag("cellar", kind, name, owner);

    tagRepo.assign({ mediaId: MEDIA, tagId, userId: owner, createdById: owner ?? ADA });

    return tagId;
};

const browse = (viewerId: string, favorite?: "yes" | "no") =>
    tagRepo
        .browseTags("cellar", null, {
            shuffle: rowidShuffleParams(1),
            kind: "performer",
            sort: "name",
            viewerId,
            rootIds: ["root"],
            favorite,
            limit: 30,
            offset: 0,
        })
        .rows.map((row) => [row.name, row.favorite]);

describe("the mark", () => {
    it("is one person's, and survives being taken back and given again", () => {
        const dad = tagged("performer", "Dad", null);

        userTagRepo.setFavorite(ADA, dad, true);
        expect(userTagRepo.isFavorite(ADA, dad)).toBe(true);
        expect(userTagRepo.isFavorite(BEN, dad)).toBe(false);

        userTagRepo.setFavorite(ADA, dad, false);
        expect(userTagRepo.isFavorite(ADA, dad)).toBe(false);
        // NULL, never 0: the partial index depends on it.
        expect(db.prepare(`SELECT "favorite" FROM "UserTag" WHERE "tagId" = ?`).get(dad)).toEqual({
            favorite: null,
        });

        userTagRepo.setFavorite(ADA, dad, true);
        expect(userTagRepo.isFavorite(ADA, dad)).toBe(true);
    });
});

describe("honors", () => {
    it("bring the heart, leave it when rescinded, and go with it", () => {
        const dad = tagged("performer", "Dad", null);

        userTagRepo.setHonored(ADA, dad, true);
        expect(userTagRepo.isFavorite(ADA, dad)).toBe(true);
        expect(userTagRepo.isHonored(ADA, dad)).toBe(true);
        expect(userTagRepo.isHonored(BEN, dad)).toBe(false);
        expect(userTagRepo.honoredTags("cellar", ADA)).toEqual([{ tagId: dad, kind: "performer" }]);

        userTagRepo.setHonored(ADA, dad, false);
        expect(userTagRepo.isHonored(ADA, dad)).toBe(false);
        expect(userTagRepo.isFavorite(ADA, dad)).toBe(true);

        userTagRepo.setHonored(ADA, dad, true);
        // A heart pressed again is not a loss of honors; taking it off is.
        userTagRepo.setFavorite(ADA, dad, true);
        expect(userTagRepo.isHonored(ADA, dad)).toBe(true);
        userTagRepo.setFavorite(ADA, dad, false);
        expect(userTagRepo.isHonored(ADA, dad)).toBe(false);
    });

    it("follow a merge, and end when the tag stops being a performer", () => {
        const misspelt = tagged("performer", "Dadd", null);
        const dad = tagged("performer", "Dad", null);

        userTagRepo.setHonored(ADA, misspelt, true);
        userTagRepo.setFavorite(ADA, dad, true);
        tagRepo.mergeTags(misspelt, dad);
        expect(userTagRepo.isHonored(ADA, dad)).toBe(true);

        tagRepo.updateTag(dad, { kind: "source" });
        expect(userTagRepo.isHonored(ADA, dad)).toBe(false);
        expect(userTagRepo.isFavorite(ADA, dad)).toBe(true);
    });

    it("filter the performers both ways", () => {
        const dad = tagged("performer", "Dad", null);
        const mum = tagged("performer", "Mum", null);

        userTagRepo.setHonored(ADA, dad, true);
        userTagRepo.setFavorite(ADA, mum, true);

        const honored = (answer: "yes" | "no") =>
            tagRepo
                .browseTags("cellar", null, {
                    shuffle: rowidShuffleParams(1),
                    kind: "performer",
                    sort: "name",
                    viewerId: ADA,
                    rootIds: ["root"],
                    honored: answer,
                    limit: 30,
                    offset: 0,
                })
                .rows.map((row) => row.name);

        expect(honored("yes")).toEqual(["Dad"]);
        expect(honored("no")).toEqual(["Mum"]);
    });
});

describe("browsing", () => {
    it("marks each viewer's own favourites, and filters to them on request", () => {
        const dad = tagged("performer", "Dad", null);
        const mum = tagged("performer", "Mum", null);

        userTagRepo.setFavorite(ADA, dad, true);
        userTagRepo.setFavorite(BEN, mum, true);

        expect(browse(ADA)).toEqual([
            ["Dad", 1],
            ["Mum", null],
        ]);
        expect(browse(BEN)).toEqual([
            ["Dad", null],
            ["Mum", 1],
        ]);
        expect(browse(ADA, "yes")).toEqual([["Dad", 1]]);
        expect(browse(BEN, "yes")).toEqual([["Mum", 1]]);
        // And everything but them, each viewer's own.
        expect(browse(ADA, "no")).toEqual([["Mum", null]]);
        expect(browse(BEN, "no")).toEqual([["Dad", null]]);
        expect(
            tagRepo.browseTags("cellar", null, {
                shuffle: rowidShuffleParams(1),
                kind: "performer",
                sort: "name",
                viewerId: ADA,
                rootIds: ["root"],
                favorite: "yes",
                limit: 30,
                offset: 0,
            }).tally?.total
        ).toBe(1);
    });
});

describe("sorting by the mark", () => {
    it("puts honors first, then favourites, then the rest, by the viewer's own marks", () => {
        const [amy, bea, cat, dee] = ["Amy", "Bea", "Cat", "Dee"].map((name) =>
            tagged("performer", name, null)
        );
        const sorted = (viewerId: string, direction?: "asc" | "desc") =>
            tagRepo
                .browseTags("cellar", null, {
                    shuffle: rowidShuffleParams(1),
                    kind: "performer",
                    sort: "favorite",
                    direction,
                    viewerId,
                    rootIds: ["root"],
                    limit: 30,
                    offset: 0,
                })
                .rows.map((row) => row.name);

        userTagRepo.setHonored(ADA, dee, true);
        userTagRepo.setFavorite(ADA, cat, true);
        // A heart given and taken back is no heart, and sorts with those never marked.
        userTagRepo.setFavorite(ADA, bea, true);
        userTagRepo.setFavorite(ADA, bea, false);
        userTagRepo.setFavorite(BEN, amy, true);

        expect(sorted(ADA)).toEqual(["Dee", "Cat", "Amy", "Bea"]);
        expect(sorted(ADA, "asc")).toEqual(["Amy", "Bea", "Cat", "Dee"]);
        expect(sorted(BEN)).toEqual(["Amy", "Bea", "Cat", "Dee"]);
    });
});

describe("when the tag changes under the mark", () => {
    it("follows a merge, keeping a favourite either side carried", () => {
        const misspelt = tagged("performer", "Dadd", null);
        const dad = tagged("performer", "Dad", null);

        userTagRepo.setFavorite(ADA, misspelt, true);
        // Ben marked both and then unmarked the target: still a favourite once they are one.
        userTagRepo.setFavorite(BEN, misspelt, true);
        userTagRepo.setFavorite(BEN, dad, false);

        tagRepo.mergeTags(misspelt, dad);

        expect(userTagRepo.isFavorite(ADA, dad)).toBe(true);
        expect(userTagRepo.isFavorite(BEN, dad)).toBe(true);
        expect(db.prepare(`SELECT count(*) AS n FROM "UserTag"`).get()).toEqual({ n: 2 });
    });

    it("follows a private tag published onto an existing public name", () => {
        const mine = tagged("tag", "beach", ADA);
        const library = tagged("tag", "beach", null);

        userTagRepo.setFavorite(ADA, mine, true);
        tagRepo.moveAssignments(mine, library, null);

        expect(userTagRepo.isFavorite(ADA, library)).toBe(true);
    });

    it("leaves only the new owner's mark on a tag made private", () => {
        const beach = tagged("tag", "beach", null);

        userTagRepo.setFavorite(ADA, beach, true);
        userTagRepo.setFavorite(BEN, beach, true);
        tagRepo.setScope(beach, ADA);

        expect(userTagRepo.isFavorite(ADA, beach)).toBe(true);
        expect(userTagRepo.isFavorite(BEN, beach)).toBe(false);
    });

    it("keeps a favourite tag whose last item was taken from it", () => {
        const dad = tagged("performer", "Dad", null);
        const mum = tagged("performer", "Mum", null);

        userTagRepo.setFavorite(ADA, dad, true);
        // `unassign` prunes what it emptied.
        tagRepo.unassign(MEDIA, dad, null);
        tagRepo.unassign(MEDIA, mum, null);

        expect(tagRepo.findById(dad)).toBeDefined();
        expect(tagRepo.findById(mum)).toBeUndefined();
    });

    it("goes with the tag when it is deleted", () => {
        const dad = tagged("performer", "Dad", null);

        userTagRepo.setFavorite(ADA, dad, true);
        tagRepo.removeTag(dad);

        expect(db.prepare(`SELECT count(*) AS n FROM "UserTag"`).get()).toEqual({ n: 0 });
    });
});

describe("browsing by picture", () => {
    const browseBy = (
        picture?: "video" | "photo" | "auto" | "none",
        sharpness?: ("sharp" | "soft" | "grainy")[]
    ) => {
        const { rows, tally } = tagRepo.browseTags("cellar", null, {
            shuffle: rowidShuffleParams(1),
            kind: "performer",
            sort: "name",
            viewerId: ADA,
            rootIds: ["root"],
            picture,
            sharpness,
            limit: 30,
            offset: 0,
        });

        expect(tally?.total).toBe(rows.length);

        return rows.map((row) => row.name);
    };

    const give = (
        tagId: string,
        source: "user" | "auto",
        mediaId: string | null,
        atMs: number | null,
        sourcePx: number | null = null
    ) =>
        db
            .prepare(
                `INSERT INTO "TagPicture" ("tagId", "source", "relPath", "smallRelPath", "mediaId",
                                           "atMs", "cropX", "cropY", "cropW", "cropH", "sourcePx")
                 VALUES (?, ?, 'a', 'b', ?, ?, 0, 0, 1, 1, ?)`
            )
            .run(tagId, source, mediaId, atMs, sourcePx);

    it("tells chosen from a video, chosen from a photo and not chosen apart", () => {
        const video = tagged("performer", "Video", null);
        const purged = tagged("performer", "Purged video", null);
        const photo = tagged("performer", "Photo", null);
        const automatic = tagged("performer", "Automatic", null);

        tagged("performer", "None", null);
        give(video, "user", MEDIA, 1_000);
        // A chosen picture wins over an automatic one.
        give(video, "auto", null, null);
        give(purged, "user", null, 1_000);
        give(photo, "user", null, null);
        give(automatic, "auto", MEDIA, 1_000);

        expect(browseBy("video")).toEqual(["Purged video", "Video"]);
        expect(browseBy("photo")).toEqual(["Photo"]);
        expect(browseBy("auto")).toEqual(["Automatic"]);
        expect(browseBy("none")).toEqual(["None"]);
        expect(browseBy()).toHaveLength(5);
    });

    it("bands the picture shown by the source pixels it spans", () => {
        const sharp = tagged("performer", "Sharp", null);
        const soft = tagged("performer", "Soft", null);
        const grainy = tagged("performer", "Grainy", null);
        const unmeasured = tagged("performer", "Unmeasured", null);

        tagged("performer", "Stand-in", null);
        give(sharp, "user", MEDIA, 1_000, 600);
        // The chosen picture is the one shown, so its pixels are the ones that count.
        give(sharp, "auto", MEDIA, 1_000, 120);
        give(soft, "auto", MEDIA, 1_000, 599);
        give(grainy, "user", MEDIA, 1_000, 299);
        give(unmeasured, "user", null, 1_000, null);

        expect(browseBy(undefined, ["sharp"])).toEqual(["Sharp"]);
        expect(browseBy(undefined, ["soft"])).toEqual(["Soft"]);
        expect(browseBy(undefined, ["grainy"])).toEqual(["Grainy"]);
        expect(browseBy(undefined, ["soft", "grainy"])).toEqual(["Grainy", "Soft"]);
    });
});

describe("recent picks", () => {
    /** Dates a pick, so the order does not depend on two statements landing in one millisecond. */
    const pickedAt = (userId: string, tagId: string, at: string): void => {
        userTagRepo.recordPick(userId, tagId);
        db.prepare(`UPDATE "UserTag" SET "pickedAt" = ? WHERE "userId" = ? AND "tagId" = ?`).run(
            at,
            userId,
            tagId
        );
    };

    it("are one person's, most recent first, a few per facet", () => {
        const dad = tagged("performer", "Dad", null);
        const mum = tagged("performer", "Mum", null);
        const gran = tagged("performer", "Gran", null);
        const beach = tagged("tag", "beach", null);

        pickedAt(ADA, dad, "2026-12-01 10:00:00.000");
        pickedAt(ADA, mum, "2026-12-03 10:00:00.000");
        pickedAt(ADA, gran, "2026-12-02 10:00:00.000");
        pickedAt(ADA, beach, "2026-12-04 10:00:00.000");
        pickedAt(BEN, dad, "2026-12-05 10:00:00.000");

        expect(userTagRepo.recentPicks("cellar", ADA, 2)).toEqual([
            { tagId: beach, kind: "tag" },
            { tagId: mum, kind: "performer" },
            { tagId: gran, kind: "performer" },
        ]);
        expect(userTagRepo.recentPicks("cellar", BEN, 8)).toEqual([
            { tagId: dad, kind: "performer" },
        ]);
        expect(userTagRepo.recentPicks("family", ADA, 8)).toEqual([]);
    });

    it("sit beside a favourite without changing it", () => {
        const dad = tagged("performer", "Dad", null);
        const mum = tagged("performer", "Mum", null);

        userTagRepo.setFavorite(ADA, dad, true);
        userTagRepo.recordPick(ADA, dad);
        userTagRepo.recordPick(ADA, mum);

        expect(userTagRepo.isFavorite(ADA, dad)).toBe(true);
        expect(userTagRepo.isFavorite(ADA, mum)).toBe(false);
        expect(userTagRepo.favoriteTags("cellar", ADA)).toEqual([
            { tagId: dad, kind: "performer" },
        ]);
    });

    it("follow a merge, keeping the later of the two", () => {
        const misspelt = tagged("performer", "Dadd", null);
        const dad = tagged("performer", "Dad", null);

        pickedAt(ADA, misspelt, "2026-12-09 10:00:00.000");
        pickedAt(ADA, dad, "2026-12-01 10:00:00.000");
        pickedAt(BEN, misspelt, "2026-12-02 10:00:00.000");

        tagRepo.mergeTags(misspelt, dad);

        const at = (userId: string) =>
            db
                .prepare(`SELECT "pickedAt" FROM "UserTag" WHERE "userId" = ? AND "tagId" = ?`)
                .pluck()
                .get(userId, dad);

        expect(at(ADA)).toBe("2026-12-09 10:00:00.000");
        expect(at(BEN)).toBe("2026-12-02 10:00:00.000");
    });

    it("do not keep a tag whose last item was taken from it", () => {
        // A favourite does; a pick is only a guess at what to offer, not a reason for the tag.
        const dad = tagged("performer", "Dad", null);

        userTagRepo.recordPick(ADA, dad);
        tagRepo.unassign(MEDIA, dad, null);

        expect(tagRepo.findById(dad)).toBeUndefined();
    });
});
