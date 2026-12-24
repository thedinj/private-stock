import Database from "better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { initializeDatabase } from "../init.js";

/**
 * Face decisions as acts (§5f "Decisions you can take back"): a press is recorded around its
 * writes, every row it writes points at it, and undoing it takes back exactly those.
 */

vi.mock("../db", async () => {
    const BetterSqlite3 = (await import("better-sqlite3")).default;
    const instance = new BetterSqlite3(":memory:");
    instance.pragma("foreign_keys = ON");

    return { db: instance, getDb: () => instance };
});

const faceRepo = await import("./faceRepo.js");
const appearanceRepo = await import("./appearanceRepo.js");
const faceDecisionRepo = await import("./faceDecisionRepo.js");
const mentionRepo = await import("./mentionRepo.js");
const tagBatchRepo = await import("./tagBatchRepo.js");
const { db: sharedDb } = await import("../db.js");

/** The room these decisions are read in: their performers are the cellar's, as tags default to. */
const CELLAR = { domain: "cellar", rootIds: [] as string[] };

let db: Database.Database;

const face = (vectorIndex: number) => ({
    vectorIndex,
    atMs: vectorIndex * 10_000,
    x: 0.1 * vectorIndex,
    y: 0.1,
    w: 0.2,
    h: 0.3,
    eyes: 30,
    score: 0.9,
});

const facesOf = (mediaId: string) =>
    db
        .prepare(
            `SELECT "id", "tagId", "decisionId", "skippedAt", "scatteredAt" FROM "Face"
              WHERE "mediaId" = ? ORDER BY "vectorIndex"`
        )
        .all(mediaId) as {
        id: string;
        tagId: string | null;
        decisionId: string | null;
        skippedAt: string | null;
        scatteredAt: string | null;
    }[];

/** An item's face ids, in order. */
const ids = (mediaId: string): string[] => facesOf(mediaId).map((row) => row.id);

const refusals = () =>
    db.prepare(`SELECT "faceId", "decisionId" FROM "FaceRefusal" ORDER BY "faceId"`).all() as {
        faceId: string;
        decisionId: string | null;
    }[];

const user = (verdict: "is" | "isNot" | "notOnePerson" | "later", tagId: string | null) => ({
    actor: "user" as const,
    userId: "someone",
    verdict,
    tagId,
    surface: "review" as const,
});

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

    for (const { name } of db
        .prepare(
            `SELECT "name" FROM sqlite_master WHERE "type" = 'table' AND "name" NOT LIKE 'sqlite_%'`
        )
        .all() as { name: string }[]) {
        if (!virtualPrefixes.some((prefix) => name.startsWith(prefix))) {
            db.exec(`DROP TABLE IF EXISTS "${name}"`);
        }
    }

    db.pragma("foreign_keys = ON");
    initializeDatabase(db);
    db.prepare(
        `INSERT INTO "User" ("id", "email", "displayName", "password", "updatedAt")
         VALUES ('someone', 'someone@example.com', 'Someone', 'x', CURRENT_TIMESTAMP)`
    ).run();

    for (const id of ["a", "b"]) {
        db.prepare(
            `INSERT INTO "Media" ("id", "kind", "title", "updatedAt")
             VALUES (?, 'video', ?, CURRENT_TIMESTAMP)`
        ).run(id, id);
        faceRepo.replaceForMedia(id, [face(0), face(1)]);
    }

    for (const id of ["jane", "kim"]) {
        db.prepare(
            `INSERT INTO "Tag" ("id", "kind", "name", "nameNorm", "updatedAt")
             VALUES (?, 'performer', ?, ?, CURRENT_TIMESTAMP)`
        ).run(id, id, id);
    }
});

describe("recording a press", () => {
    it("stamps every row the press writes, and counts them", () => {
        const { decisionId } = faceDecisionRepo.record(user("is", "jane"), () => {
            appearanceRepo.confirmPerson(ids("a"), ids("a")[0], "jane", "someone");
            appearanceRepo.refusePerson(ids("b"), ids("b")[0], "jane", "someone");
        });

        expect(decisionId).not.toBeNull();
        expect(facesOf("a").map((row) => row.decisionId)).toEqual([decisionId, decisionId]);
        expect(refusals().map((row) => row.decisionId)).toEqual([decisionId, decisionId]);
        expect(faceDecisionRepo.find(decisionId!, CELLAR)).toMatchObject({
            verdict: "is",
            tagName: "jane",
            faceCount: 4,
            itemCount: 2,
        });
    });

    it("leaves nothing behind for a press that wrote nothing, and joins one already under way", () => {
        expect(faceDecisionRepo.record(user("is", "jane"), () => 0).decisionId).toBeNull();

        const outer = faceDecisionRepo.record(user("isNot", "jane"), () =>
            faceDecisionRepo.record(user("isNot", "jane"), () =>
                faceRepo.refuseOnItems(["a"], "jane", "someone")
            )
        );

        expect(outer.result.decisionId).toBe(outer.decisionId);
        expect(db.prepare(`SELECT count(*) FROM "FaceDecision"`).pluck().get()).toBe(1);
    });

    it("keeps the tag batch it made, and the decision through a re-run of the faces stage", () => {
        db.prepare(
            `INSERT INTO "User" ("id", "email", "displayName", "password", "updatedAt")
             VALUES ('u2', 'u2@example.com', 'U2', 'x', CURRENT_TIMESTAMP)`
        ).run();

        const { decisionId } = faceDecisionRepo.record(user("is", "jane"), () => {
            appearanceRepo.confirmPerson(ids("a"), ids("a")[0], "jane", "someone");
            tagBatchRepo.applyAssignments({
                userId: "someone",
                scope: null,
                summary: "jane on 1 item",
                assignments: [{ mediaId: "a", tagId: "jane" }],
            });
        });

        expect(faceDecisionRepo.find(decisionId!, CELLAR)?.tagBatchId).not.toBeNull();

        faceRepo.replaceForMedia("a", [face(0), face(1)]);

        expect(facesOf("a").map((row) => row.decisionId)).toEqual([decisionId, decisionId]);
    });
});

describe("undoing a press", () => {
    it("takes back what it wrote and still holds, and nothing a later press rewrote", () => {
        const first = faceDecisionRepo.record(user("isNot", "jane"), () =>
            faceRepo.refuseOnItems(["a", "b"], "jane", "someone")
        ).decisionId!;
        const second = faceDecisionRepo.record(user("is", "kim"), () =>
            appearanceRepo.confirmPerson(ids("b"), ids("b")[0], "kim", "someone")
        ).decisionId!;

        expect(faceDecisionRepo.undo(first, "someone")).toMatchObject({ refusals: 4 });
        expect(refusals()).toEqual([]);
        expect(facesOf("b").map((row) => row.tagId)).toEqual(["kim", "kim"]);
        expect(faceDecisionRepo.find(first, CELLAR)?.undoneAt).not.toBeNull();

        faceDecisionRepo.undo(second, "someone");

        expect(facesOf("b").map((row) => row.tagId)).toEqual([null, null]);
    });

    /** Adds a face to "a" and names it, as Who is this? does. */
    const addNamed = (id: string, tagId: string): string =>
        faceDecisionRepo.record(user("is", tagId), () => {
            faceRepo.addFace({
                id,
                mediaId: "a",
                atMs: 5000,
                x: 0.5,
                y: 0.5,
                w: 0.1,
                h: 0.1,
                eyes: 40,
                score: 0.9,
                width: 1600,
                height: 900,
            });
            appearanceRepo.confirmPerson([id], id, tagId, "someone");
        }).decisionId!;

    it("takes away a face the press added, its person with it", () => {
        const decisionId = addNamed("new", "jane");

        expect(appearanceRepo.itemPeople("a")).toMatchObject([
            { bestFaceId: "new", confirmedTagId: "jane", legible: 1 },
        ]);
        expect(faceDecisionRepo.undo(decisionId, "someone").faces).toBe(1);
        expect(appearanceRepo.itemPeople("a")).toEqual([]);
        expect(faceRepo.addedFaces(null)).toEqual([]);
        expect(facesOf("a")).toHaveLength(2);
    });

    it("takes it away once untagged too, but not once a later press named it", () => {
        const first = addNamed("new", "jane");

        db.prepare(
            `UPDATE "Face" SET "tagId" = NULL, "decisionId" = NULL WHERE "id" = 'new'`
        ).run();
        faceDecisionRepo.record(user("is", "kim"), () =>
            appearanceRepo.confirmPerson(["new"], "new", "kim", "someone")
        );
        faceDecisionRepo.undo(first, "someone");
        expect(faceRepo.addedFaces(null)).toHaveLength(1);

        db.prepare(
            `UPDATE "Face" SET "tagId" = NULL, "decisionId" = NULL WHERE "id" = 'new'`
        ).run();
        faceDecisionRepo.undo(first, "someone");
        expect(faceRepo.addedFaces(null)).toEqual([]);
    });

    it("brings back faces set aside, or taken out of grouping", () => {
        const later = faceDecisionRepo.record(user("later", null), () =>
            appearanceRepo.setAsidePeople(ids("a"), "someone")
        ).decisionId!;
        const scattered = faceDecisionRepo.record(user("notOnePerson", null), () =>
            appearanceRepo.scatterPeople(ids("b"), "someone")
        ).decisionId!;

        expect(facesOf("a").every((row) => row.skippedAt !== null)).toBe(true);
        expect(facesOf("b").every((row) => row.scatteredAt !== null)).toBe(true);

        faceDecisionRepo.undo(later, "someone");
        faceDecisionRepo.undo(scattered, "someone");

        expect(facesOf("a").every((row) => row.skippedAt === null)).toBe(true);
        expect(facesOf("b").every((row) => row.scatteredAt === null)).toBe(true);
    });

    it("withdraws an item refused once the tag is added again", () => {
        faceDecisionRepo.record(user("isNot", "jane"), () => {
            faceRepo.refuseOnItems(["a"], "jane", "someone");
            mentionRepo.refuseItems("jane", ["a"], "someone");
        });

        tagBatchRepo.applyAssignments({
            userId: "someone",
            scope: null,
            summary: "jane on 1 item",
            assignments: [{ mediaId: "a", tagId: "jane" }],
        });

        expect(db.prepare(`SELECT count(*) FROM "ItemRefusal"`).pluck().get()).toBe(0);
        expect(refusals()).toEqual([]);
    });
});

describe("History", () => {
    it("pages decisions newest first, by who made them", () => {
        for (let i = 0; i < 3; i += 1) {
            const tagId = i === 1 ? "kim" : "jane";
            const { decisionId } = faceDecisionRepo.record(user("isNot", tagId), () =>
                faceRepo.refuseOnItems([i === 0 ? "a" : "b"], tagId, "someone")
            );

            db.prepare(
                `UPDATE "FaceDecision" SET "createdAt" = datetime('2026-10-10', '+${i} minutes')
                  WHERE "id" = ?`
            ).run(decisionId);
        }

        const first = faceDecisionRepo.page({
            room: CELLAR,
            actor: "user",
            tagId: null,
            byName: false,
            before: null,
            limit: 2,
        });
        const rest = faceDecisionRepo.page({
            room: CELLAR,
            actor: "user",
            tagId: null,
            byName: false,
            before: { createdAt: first[1].createdAt, id: first[1].id },
            limit: 2,
        });

        expect(first).toHaveLength(2);
        expect(rest).toHaveLength(1);
        expect(
            faceDecisionRepo.page({
                room: CELLAR,
                actor: "app",
                tagId: null,
                byName: false,
                before: null,
                limit: 5,
            })
        ).toEqual([]);
        expect(
            faceDecisionRepo.page({
                room: CELLAR,
                actor: null,
                tagId: "kim",
                byName: false,
                before: null,
                limit: 5,
            })
        ).toHaveLength(1);
    });

    it("keeps what names tagged by themselves to a list of its own", () => {
        faceDecisionRepo.record({ ...user("is", "jane"), actor: "app", surface: "byName" }, () =>
            faceRepo.refuseOnItems(["a"], "jane", "someone")
        );

        const of = (byName: boolean) =>
            faceDecisionRepo.page({
                room: CELLAR,
                actor: "app",
                tagId: null,
                byName,
                before: null,
                limit: 5,
            });

        expect(of(false)).toEqual([]);
        expect(of(true)).toHaveLength(1);
    });
});
