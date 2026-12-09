import Database from "better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { initializeDatabase } from "../init.js";

/**
 * Names tagging by themselves (§5d): which items a performer's name would tag, and what the rule
 * reads of each performer.
 */

vi.mock("../db", async () => {
    const BetterSqlite3 = (await import("better-sqlite3")).default;
    const instance = new BetterSqlite3(":memory:");
    instance.pragma("foreign_keys = ON");

    return { db: instance, getDb: () => instance };
});

const nameAutoTagRepo = await import("./nameAutoTagRepo.js");
const tagRepo = await import("./tagRepo.js");
const { db: sharedDb } = await import("../db.js");

const db = sharedDb as unknown as Database.Database;

const item = (id: string, rootId = "rc"): string => {
    db.prepare(
        `INSERT INTO "Media" ("id", "kind", "listable", "listRootId", "updatedAt")
         VALUES (?, 'video', 1, ?, CURRENT_TIMESTAMP)`
    ).run(id, rootId);

    return id;
};

const mention = (mediaId: string, tagId: string, field = "filename"): void => {
    db.prepare(`INSERT INTO "MediaMention" ("mediaId", "tagId", "field") VALUES (?, ?, ?)`).run(
        mediaId,
        tagId,
        field
    );
};

const tag = (mediaId: string, tagId: string, source = "user"): void => {
    db.prepare(
        `INSERT INTO "MediaTag" ("id", "mediaId", "tagId", "source") VALUES (?, ?, ?, ?)`
    ).run(`${mediaId}-${tagId}`, mediaId, tagId, source);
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
            ('u1', 'u1@example.test', 'U1', 'x', CURRENT_TIMESTAMP);
        INSERT INTO "MediaRoot" ("id", "path", "label", "enabled", "domain", "updatedAt") VALUES
            ('rc', '/media/c', 'C', 1, 'cellar', CURRENT_TIMESTAMP),
            ('rf', '/media/f', 'F', 1, 'family', CURRENT_TIMESTAMP);
    `);
});

describe("candidates", () => {
    it("pairs what names a performer, untagged and unrefused, in their own room", () => {
        const kate = tagRepo.ensureTag("cellar", "performer", "Kate Lynx", null);

        for (const id of ["named", "tagged", "refused", "onScreen"]) item(id);
        item("parlour", "rf");

        mention("named", kate);
        mention("tagged", kate);
        mention("refused", kate, "title");
        mention("onScreen", kate, "screen");
        mention("parlour", kate);
        tag("tagged", kate);
        db.prepare(`INSERT INTO "ItemRefusal" ("mediaId", "tagId") VALUES ('refused', ?)`).run(
            kate
        );

        expect(nameAutoTagRepo.candidates(null)).toEqual([{ mediaId: "named", tagId: kate }]);
        expect(nameAutoTagRepo.candidates("family")).toEqual([]);
    });
});

describe("performers", () => {
    it("reads names, what a person tagged from them, refusals and clashes", () => {
        const sola = tagRepo.ensureTag("cellar", "performer", "solazola", null);
        const rae = tagRepo.ensureTag("cellar", "performer", "RaeRiley", null);

        tagRepo.ensureTag("cellar", "source", "raeriley", null);
        db.prepare(
            `INSERT INTO "TagAlias" ("id", "tagId", "name", "nameNorm") VALUES ('a1', ?, 'Sola Zola', 'sola zola')`
        ).run(sola);

        for (const id of ["a", "b", "c", "d"]) {
            item(id);
            mention(id, sola);
        }

        tag("a", sola);
        tag("b", sola);
        // Tagged by faces, and by the rule itself: neither is a person's say-so.
        tag("c", sola, "ai");
        tag("d", sola, "filename");

        const byId = new Map(
            nameAutoTagRepo.performers([sola, rae]).map((performer) => [performer.tagId, performer])
        );

        expect(byId.get(sola)).toMatchObject({
            name: "solazola",
            names: ["solazola", "Sola Zola"],
            earned: 2,
            refused: false,
            clash: false,
        });
        expect(byId.get(rae)).toMatchObject({ clash: true });
    });

    it("counts items named on screen only when asked to, for a name read on screen", () => {
        const sola = tagRepo.ensureTag("cellar", "performer", "solazola", null);

        for (const id of ["a", "b", "c"]) {
            item(id);
            mention(id, sola, "screen");
            tag(id, sola);
        }

        expect(nameAutoTagRepo.performers([sola])[0].earned).toBe(0);
        expect(
            nameAutoTagRepo.performers([sola], ["filename", "title", "metadata", "screen"])[0]
                .earned
        ).toBe(3);
    });
});
