import Database from "better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { rowidShuffleParams } from "@private-stock/core";

import { initializeDatabase } from "../init.js";

/** A tag's links (§6 "A tag's links"): kept in order, and never lost with a merge or an untag. */

let db: Database.Database;

vi.mock("../db", async () => {
    const BetterSqlite3 = (await import("better-sqlite3")).default;
    const instance = new BetterSqlite3(":memory:");
    instance.pragma("foreign_keys = ON");

    return { db: instance, getDb: () => instance };
});

const tagRepo = await import("./tagRepo.js");
const { linksByTag, setLinks } = await import("./tagLinkRepo.js");
const { db: sharedDb } = await import("../db.js");

const ADA = "u-ada";
const A = "https://a.test/";
const B = "https://b.test/";
const C = "https://c.test/";

beforeEach(() => {
    db = sharedDb as unknown as Database.Database;
    initializeDatabase(db);
    db.exec(`DELETE FROM "Tag"; DELETE FROM "User";`);
    db.prepare(
        `INSERT INTO "User" ("id", "email", "displayName", "password", "updatedAt")
         VALUES (?, 'ada@example.test', 'Ada', 'x', CURRENT_TIMESTAMP)`
    ).run(ADA);
});

const givenTag = (name: string, kind = "performer", owner: string | null = null): string =>
    tagRepo.ensureTag("cellar", kind, name, owner, ADA);

const linksOf = (tagId: string): string[] | undefined => linksByTag([tagId]).get(tagId);

describe("a tag's links", () => {
    it("keeps the order given and one of each, and replaces the list whole", () => {
        const jane = givenTag("Jane");

        setLinks(jane, [C, A, C]);
        expect(linksOf(jane)).toEqual([C, A]);

        setLinks(jane, [A, B]);
        expect(linksOf(jane)).toEqual([A, B]);

        setLinks(jane, []);
        expect(linksOf(jane)).toEqual([]);
    });

    it("reads several tags at once, each with its own", () => {
        const jane = givenTag("Jane");
        const joan = givenTag("Joan");
        setLinks(jane, [A]);

        expect(linksByTag([jane, joan])).toEqual(
            new Map([
                [jane, [A]],
                [joan, []],
            ])
        );
    });

    it("moves to the end of the survivor's in a merge", () => {
        const from = givenTag("J. Doe");
        const into = givenTag("Jane");
        setLinks(from, [B, C]);
        setLinks(into, [A, B]);

        tagRepo.mergeTags(from, into);

        expect(linksOf(into)).toEqual([A, B, C]);
        expect(linksOf(from)).toEqual([]);
    });

    it("follows a private tag published onto the library's name", () => {
        const mine = givenTag("Beach", "tag", ADA);
        const library = givenTag("Beach", "tag");
        setLinks(mine, [A]);

        tagRepo.moveAssignments(mine, library, null);

        expect(linksOf(library)).toEqual([A]);
    });

    it("keeps an emptied tag, and goes with a deleted one", () => {
        const jane = givenTag("Jane");
        const stray = givenTag("Stray");
        setLinks(jane, [A]);

        expect(tagRepo.pruneUnused([jane, stray])).toBe(1);
        expect(tagRepo.findById(jane)).toBeDefined();

        tagRepo.removeTag(jane);
        expect(db.prepare(`SELECT count(*) AS n FROM "TagLink"`).get()).toEqual({ n: 0 });
    });

    it("filters the performers by whether they have any, with a count for each answer", () => {
        const jane = givenTag("Jane");
        const mary = givenTag("Mary");
        setLinks(jane, [A, B]);

        const browse = (links?: "yes" | "no") => {
            const page = tagRepo.browseTags("cellar", null, {
                kind: "performer",
                sort: "name",
                shuffle: rowidShuffleParams(1),
                viewerId: ADA,
                rootIds: ["root"],
                // Neither is on an item here.
                unused: true,
                links,
                limit: 10,
                offset: 0,
            });

            return { ...page, ...page.tally };
        };

        expect(browse("yes").rows.map((row) => row.id)).toEqual([jane]);
        expect(browse("no").rows.map((row) => row.id)).toEqual([mary]);
        expect(browse("yes")).toMatchObject({
            total: 1,
            counts: { "links:yes": 1, "links:no": 1 },
        });
    });
});
