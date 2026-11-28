import Database from "better-sqlite3";
import { describe, expect, it, vi } from "vitest";

import { initializeDatabase } from "./init.js";

/**
 * The hot tables' layout (§20 "The hot tables stay in memory"): which pages are theirs, and the
 * byte ranges read to keep them warm.
 */

vi.mock("./db", async () => {
    const BetterSqlite3 = (await import("better-sqlite3")).default;
    const instance = new BetterSqlite3(":memory:");

    return { db: instance, getDb: () => instance };
});

const { pagesOf } = await import("./repos/pageRepo.js");
const { runsOf } = await import("./warmUp.js");
const { db: sharedDb } = await import("./db.js");
const db = sharedDb as unknown as Database.Database;

describe("pagesOf", () => {
    it("lists every page of a table and its indexes, and only theirs", () => {
        initializeDatabase(db);

        const roots = db
            .prepare(`SELECT "rootpage" FROM sqlite_schema WHERE "tbl_name" = 'Media'`)
            .pluck()
            .all() as number[];
        const { pageSize, pages } = pagesOf(["Media"]);
        const tagRoot = db
            .prepare(`SELECT "rootpage" FROM sqlite_schema WHERE "name" = 'Tag'`)
            .pluck()
            .get() as number;

        expect(pageSize).toBe(db.pragma("page_size", { simple: true }));
        expect(pages).toEqual(expect.arrayContaining(roots.filter((root) => root > 0)));
        expect(pages).not.toContain(tagRoot);
        expect(pages).toEqual([...pages].sort((a, b) => a - b));
    });
});

describe("runsOf", () => {
    it("turns pages into byte ranges, reading through small gaps", () => {
        expect(runsOf({ pageSize: 4096, pages: [1, 2, 3, 10, 100, 101] })).toEqual([
            [0, 10 * 4096],
            [99 * 4096, 2 * 4096],
        ]);
    });

    it("has nothing to read for no pages", () => {
        expect(runsOf({ pageSize: 4096, pages: [] })).toEqual([]);
    });
});
