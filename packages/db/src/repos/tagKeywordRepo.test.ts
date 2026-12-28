import Database from "better-sqlite3";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { mediaQuerySchema, type MediaQuery } from "@private-stock/core";

import { initializeDatabase } from "../init.js";

/**
 * Keywords on performers and sources (§6): what a private one shows and to whom, and that merging,
 * refiling and tidying the vocabulary neither lose an assignment nor leave a wrong one.
 */

vi.mock("../db", async () => {
    const BetterSqlite3 = (await import("better-sqlite3")).default;
    const instance = new BetterSqlite3(":memory:");
    instance.pragma("foreign_keys = ON");

    return { db: instance, getDb: () => instance };
});

const mediaRepo = await import("./mediaRepo.js");
const tagKeywordRepo = await import("./tagKeywordRepo.js");
const keywordReachRepo = await import("./keywordReachRepo.js");
const searchRepo = await import("./searchRepo.js");
const tagRepo = await import("./tagRepo.js");
const { db: sharedDb } = await import("../db.js");

const ROOT = "aaaaaaaa-0000-4000-8000-000000000000";
const USER = "99999999-0000-4000-8000-000000000000";
const OTHER = "99999999-0000-4000-8000-000000000001";

const db = sharedDb as unknown as Database.Database;
let made = 0;

const tag = (kind: string, owner: string | null = null): string =>
    tagRepo.ensureTag("cellar", kind, `Name ${(made += 1)}`, owner, owner ?? USER);

const carried = (tagId: string, viewer = USER): string[] =>
    tagKeywordRepo.carriedBy([tagId], viewer).map((row) => row.tagId);

const addItem = (id: string, tagIds: string[] = []): void => {
    db.prepare(
        `INSERT INTO "Media" ("id", "kind", "title", "updatedAt")
         VALUES (?, 'video', ?, CURRENT_TIMESTAMP)`
    ).run(id, `Item ${id}`);
    db.prepare(
        `INSERT INTO "MediaFile"
             ("id", "rootId", "relPath", "size", "mtime", "lastSeenAt", "updatedAt")
         VALUES (?, ?, ?, 1024, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
    ).run(`f-${id}`, ROOT, `${id}.mp4`);
    db.prepare(
        `INSERT INTO "MediaFileLink" ("id", "mediaId", "fileId", "role")
         VALUES (?, ?, ?, 'original')`
    ).run(`l-${id}`, id, `f-${id}`);

    for (const tagId of tagIds) {
        tagRepo.assign({ mediaId: id, tagId, userId: null, createdById: USER });
    }
};

const found = (query: Partial<MediaQuery>, viewer = USER): string[] =>
    mediaRepo
        .listMedia(mediaQuerySchema.parse(query), viewer, [ROOT])
        .rows.map((row) => row.id)
        .sort();

beforeAll(() => {
    initializeDatabase(db);
    db.prepare(
        `INSERT INTO "MediaRoot" ("id", "path", "label", "enabled", "updatedAt")
         VALUES (?, 'videos', 'Videos', 1, CURRENT_TIMESTAMP)`
    ).run(ROOT);

    for (const userId of [USER, OTHER]) {
        db.prepare(
            `INSERT INTO "User" ("id", "email", "displayName", "password", "updatedAt")
             VALUES (?, ?, 'User', 'x', CURRENT_TIMESTAMP)`
        ).run(userId, `${userId}@example.test`);
    }
});

describe("keywords on performers and sources", () => {
    it("shows a private one to its owner alone", () => {
        const performer = tag("performer");
        const open = tag("tag");
        const secret = tag("tag", OTHER);
        tagKeywordRepo.add([performer], open, USER);
        tagKeywordRepo.add([performer], secret, OTHER);

        expect(carried(performer)).toEqual([open]);
        expect(carried(performer, OTHER)).toEqual([open, secret]);
        expect(
            tagKeywordRepo.inUse("cellar", "performer", USER).map((row) => row.tagId)
        ).not.toContain(secret);
    });

    it("goes on performers and sources, and only a keyword does", () => {
        const performer = tag("performer");
        const keyword = tag("tag");

        expect(() => tagKeywordRepo.add([keyword], tag("tag"), USER)).toThrow();
        expect(() => tagKeywordRepo.add([performer], tag("source"), USER)).toThrow();
        expect(tagKeywordRepo.add([performer, tag("source")], keyword, USER)).toBe(2);
        expect(tagKeywordRepo.add([performer], keyword, USER)).toBe(0);
    });

    it("follows a performer, and a keyword, into what it is merged with", () => {
        const [kept, folded] = [tag("performer"), tag("performer")];
        const [both, only, into] = [tag("tag"), tag("tag"), tag("tag")];
        tagKeywordRepo.add([kept, folded], both, USER);
        tagKeywordRepo.add([folded], only, USER);

        tagRepo.mergeTags(folded, kept);
        expect(carried(kept).sort()).toEqual([both, only].sort());

        tagRepo.mergeTags(only, into);
        expect(carried(kept).sort()).toEqual([both, into].sort());
    });

    it("keeps a keyword only a performer carries when the unused are tidied", () => {
        const keyword = tag("tag");
        const unused = tag("tag");
        const performer = tag("performer");
        tagKeywordRepo.add([performer], keyword, USER);

        tagRepo.pruneUnused([keyword, unused]);
        expect(tagRepo.findById(keyword)).toBeDefined();
        expect(tagRepo.findById(unused)).toBeUndefined();
    });
});

describe("searching by a performer's keyword (§5c)", () => {
    const search = `Zinfandel`;

    beforeAll(() => {
        const keyword = tagRepo.ensureTag("cellar", "tag", search, null, USER);
        const secret = tagRepo.ensureTag("cellar", "tag", "Quillwort", OTHER, OTHER);
        const performer = tag("performer");
        tagKeywordRepo.add([performer], keyword, USER);
        tagKeywordRepo.add([performer], secret, OTHER);
        addItem("s-own", [keyword]);
        addItem("s-through", [performer]);
        addItem("s-neither");
        // As the worker's index job writes it: the item's own tags, by name.
        searchRepo.upsertDocument({
            mediaId: "s-own",
            filename: "",
            title: "",
            performers: "",
            tags: search,
            attributes: "",
            notes: "",
            ocr: "",
            variants: "",
        });
    });

    it("finds both by default, and either alone when asked", () => {
        expect(found({ search })).toEqual(["s-own", "s-through"]);
        expect(found({ search, searchIn: "items" })).toEqual(["s-own"]);
        expect(found({ search, searchIn: "keywords" })).toEqual(["s-through"]);
        expect(found({ search, sort: "relevance" }).length).toBe(2);
    });

    it("puts the item's own match first by relevance", () => {
        const [first] = mediaRepo.listMedia(
            mediaQuerySchema.parse({ search, sort: "relevance" }),
            USER,
            [ROOT]
        ).rows;

        expect(first?.id).toBe("s-own");
    });

    it("does not give away somebody else's private keyword", () => {
        expect(found({ search: "Quillwort" })).toEqual([]);
        expect(found({ search: "Quillwort" }, OTHER)).toEqual(["s-through"]);
    });
});

describe("keywords on them and on their items (§6)", () => {
    const VIEWER = { userId: USER, rootIds: [ROOT] };
    let ids: Record<"own" | "often" | "once" | "none", string>;
    let keyword: string;
    let secret: string;

    beforeAll(() => {
        ids = {
            own: tag("performer"),
            often: tag("performer"),
            once: tag("performer"),
            none: tag("performer"),
        };
        // Private, as nearly every real one is.
        keyword = tag("tag", USER);
        secret = tag("tag", OTHER);
        tagKeywordRepo.add([ids.own], keyword, USER);

        const put = (id: string, performer: string, tagged: boolean) => {
            addItem(id, [performer]);
            if (tagged) {
                tagRepo.assign({ mediaId: id, tagId: keyword, userId: USER, createdById: USER });
            }
        };

        for (const n of [1, 2, 3]) put(`k-often-${n}`, ids.often, true);
        put("k-once-1", ids.once, true);
        for (const n of [2, 3, 4]) put(`k-once-${n}`, ids.once, false);
        put("k-none", ids.none, false);
        tagRepo.assign({ mediaId: "k-none", tagId: secret, userId: OTHER, createdById: OTHER });
    });

    const listed = (options: Partial<Parameters<typeof tagRepo.browseTags>[2]>, viewer = USER) => {
        const { rows, tally } = tagRepo.browseTags("cellar", null, {
            kind: "performer",
            sort: "keywordItems",
            shuffle: { a: 1, b: 0, prime: 101 },
            viewerId: viewer,
            rootIds: [ROOT],
            limit: 100,
            offset: 0,
            keywords: [keyword],
            ...options,
        });

        expect(rows).toHaveLength(tally?.total ?? -1);

        return rows;
    };
    const names = (...args: Parameters<typeof listed>) =>
        listed(...args).map(
            (row) => Object.entries(ids).find(([, id]) => id === row.id)?.[0] ?? row.id
        );

    it("finds them either way by default, and either alone", () => {
        expect(names({})).toEqual(["often", "once", "own"]);
        expect(names({ keywordsOn: "them" })).toEqual(["own"]);
        expect(names({ keywordsOn: "videos" })).toEqual(["often", "once"]);
    });

    it("asks for more than one item, never of a keyword on them", () => {
        expect(names({ keywordAmount: "several" })).toEqual(["often", "own"]);
        expect(names({ keywordsOn: "videos", keywordAmount: "half" })).toEqual(["often"]);
    });

    it("leaves out by the same rule it lets in by", () => {
        const without = (options: Parameters<typeof listed>[0]) =>
            names({ keywords: [], notKeywords: [keyword], sort: "name", ...options });

        expect(without({})).toContain("none");
        expect(without({})).not.toContain("once");
        expect(without({ keywordAmount: "half" })).toContain("once");
        expect(without({ keywordsOn: "them" })).not.toContain("own");
    });

    it("lets all of several come from different places", () => {
        const other = tag("tag", USER);
        tagKeywordRepo.add([ids.often], other, USER);
        const both = { keywords: [keyword, other], keywordMatch: "all" as const };

        expect(names({ ...both, sort: "count" })).toEqual(["often"]);
        expect(names({ ...both, sort: "count", keywordsOn: "them" })).toEqual([]);
        tagKeywordRepo.remove([ids.often], other);
    });

    it("gives each row its figures for the one keyword", () => {
        expect(listed({}).map((row) => [row.pickedItems, row.pickedOnThem])).toEqual([
            [3, 0],
            [1, 0],
            [0, 1],
        ]);
        expect(names({ sort: "keywordShare", direction: "asc" })[0]).toBe("often");
    });

    it("says nothing to anybody else of a private keyword", () => {
        expect(names({}, OTHER)).toEqual([]);
        expect(keywordReachRepo.reachOf([keyword], { ...VIEWER, userId: OTHER }).size).toBe(0);
        const offered = keywordReachRepo.reachable("cellar", "performer", VIEWER);

        expect(offered.map((row) => row.tagId)).not.toContain(secret);
        expect(offered.find((row) => row.tagId === keyword)).toMatchObject({
            anywhere: 3,
            them: 1,
            videos: 2,
        });
    });

    it("reaches as many performers as the list it opens", () => {
        expect(keywordReachRepo.reachOf([keyword], VIEWER).get(keyword)).toEqual({
            performer: listed({}).length,
            source: 0,
        });
        const [first] = tagRepo.browseTags("cellar", USER, {
            kind: "tag",
            sort: "reach",
            shuffle: { a: 1, b: 0, prime: 101 },
            viewerId: USER,
            rootIds: [ROOT],
            limit: 1,
            offset: 0,
        }).rows;

        expect(first?.id).toBe(keyword);
    });

    it("names a row's own keywords, then the most on its items", () => {
        const extra = [tag("tag"), tag("tag")];

        for (const id of extra) {
            tagRepo.assign({
                mediaId: "k-often-1",
                tagId: id,
                userId: null,
                createdById: USER,
            });
        }
        const rows = keywordReachRepo.keywordsOf("cellar", [ids.own, ids.often], 2, VIEWER);
        const of = (id: string) =>
            rows
                .filter((row) => row.carrierId === id)
                .map((row) => [row.tagId, row.onThem, row.items]);

        expect(of(ids.own)).toEqual([[keyword, 1, 0]]);
        expect(of(ids.often)).toEqual([
            [keyword, 0, 3],
            [extra[0], 0, 1],
        ]);
    });
});
