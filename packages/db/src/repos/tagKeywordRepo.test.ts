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
