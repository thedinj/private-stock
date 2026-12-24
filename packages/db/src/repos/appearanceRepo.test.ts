import Database from "better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { initializeDatabase } from "../init.js";

/**
 * Suggestions (§5f "Suggestions"): which appearances are asked about, and what saying "them" or
 * "not them" of one writes.
 */

vi.mock("../db", async () => {
    const BetterSqlite3 = (await import("better-sqlite3")).default;
    const instance = new BetterSqlite3(":memory:");
    instance.pragma("foreign_keys = ON");

    return { db: instance, getDb: () => instance };
});

const appearanceRepo = await import("./appearanceRepo.js");
const faceRepo = await import("./faceRepo.js");
const faceDecisionRepo = await import("./faceDecisionRepo.js");
const mediaRepo = await import("./mediaRepo.js");
const { db: sharedDb } = await import("../db.js");

let db: Database.Database;

const LINES = { line: 0.55, margin: 0.1 };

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

const listable = (mediaId: string): void => {
    db.prepare(
        `INSERT OR IGNORE INTO "MediaRoot" ("id", "path", "label", "updatedAt")
         VALUES ('root', '/media', 'Media', CURRENT_TIMESTAMP)`
    ).run();
    db.prepare(
        `INSERT INTO "MediaFile" ("id", "rootId", "relPath", "size", "mtime", "lastSeenAt", "updatedAt")
         VALUES (?, 'root', ?, 1, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
    ).run(`file-${mediaId}`, `${mediaId}.mp4`);
    db.prepare(
        `INSERT INTO "MediaFileLink" ("id", "mediaId", "fileId", "role") VALUES (?, ?, ?, 'original')`
    ).run(`link-${mediaId}`, mediaId, `file-${mediaId}`);
    db.prepare(`UPDATE "Media" SET "listable" = 1 WHERE "id" = ?`).run(mediaId);
};

/** An item with one person on it, their two faces, matched to `tagId` at `score`. */
const person = (mediaId: string, tagId: string, score: number, extra = {}): string[] => {
    db.prepare(
        `INSERT INTO "Media" ("id", "kind", "title", "updatedAt") VALUES (?, 'video', ?, CURRENT_TIMESTAMP)`
    ).run(mediaId, mediaId);
    listable(mediaId);
    faceRepo.replaceForMedia(mediaId, [face(0), face(1)]);

    const faceIds = (
        db
            .prepare(`SELECT "id" FROM "Face" WHERE "mediaId" = ? ORDER BY "vectorIndex"`)
            .all(mediaId) as { id: string }[]
    ).map((row) => row.id);

    appearanceRepo.writeAppearances({
        removed: [],
        rescored: [],
        added: [
            {
                id: `p-${mediaId}`,
                mediaId,
                faceIds,
                bestFaceId: faceIds[0],
                legible: true,
                matchTagId: tagId,
                score,
                second: 0.2,
                secondTagId: null,
                bestFaceScore: null,
                newPersonId: null,
                ...extra,
            },
        ],
    });

    return faceIds;
};

const suggested = (tagId = "jane"): string[] =>
    appearanceRepo
        .suggestions({ tagId, rootIds: ["root"], lines: LINES, kind: null, after: null, limit: 50 })
        .map((row) => row.mediaId);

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

    for (const id of ["jane", "kim"]) {
        db.prepare(
            `INSERT INTO "Tag" ("id", "kind", "name", "nameNorm", "updatedAt")
             VALUES (?, 'performer', ?, ?, CURRENT_TIMESTAMP)`
        ).run(id, id, id);
    }
});

describe("what is suggested", () => {
    it("asks about a legible person clearly them, surest first, and counts them", () => {
        person("a", "jane", 0.6);
        person("b", "jane", 0.8);
        person("weak", "jane", 0.5);
        person("small", "jane", 0.9, { legible: false });
        person("close", "jane", 0.6, { second: 0.55 });

        expect(suggested()).toEqual(["b", "a"]);
        expect(appearanceRepo.suggestedPerformers(["root"], LINES, null)).toEqual([
            { tagId: "jane", count: 2 },
        ]);
    });

    it("asks at the same line where the item's text names them", () => {
        person("named", "jane", 0.5);
        db.prepare(
            `INSERT INTO "MediaMention" ("mediaId", "tagId", "field") VALUES ('named', 'jane', 'title')`
        ).run();

        expect(suggested()).toEqual([]);
    });

    it("leaves out items tagged, refused, or a person somebody decided", () => {
        person("tagged", "jane", 0.8);
        person("refused", "jane", 0.8);
        const seen = person("seen", "jane", 0.8);
        const unseen = person("unseen", "jane", 0.8);
        const confirmed = person("theirs", "jane", 0.8);
        const extra = person("extra", "jane", 0.8);

        db.prepare(
            `INSERT INTO "MediaTag" ("id", "mediaId", "tagId", "source") VALUES ('t', 'tagged', 'jane', 'user')`
        ).run();
        db.prepare(
            `INSERT INTO "ItemRefusal" ("tagId", "mediaId") VALUES ('jane', 'refused')`
        ).run();
        db.prepare(
            `INSERT INTO "FaceRefusal" ("faceId", "tagId", "how") VALUES (?, 'jane', 'shown')`
        ).run(seen[0]);
        // A refusal carried to a face nobody saw does not speak for the person.
        db.prepare(
            `INSERT INTO "FaceRefusal" ("faceId", "tagId", "how") VALUES (?, 'jane', 'inferred')`
        ).run(unseen[1]);
        db.prepare(`UPDATE "Face" SET "tagId" = 'kim' WHERE "id" = ?`).run(confirmed[1]);
        // "Not naming them": set aside, so not asked about here either.
        appearanceRepo.setAsidePeople(extra, "someone");

        expect(suggested()).toEqual(["unseen"]);
    });

    it("pages after the last one shown", () => {
        person("a", "jane", 0.9);
        person("b", "jane", 0.8);

        const [first] = appearanceRepo.suggestions({
            tagId: "jane",
            rootIds: ["root"],
            lines: LINES,
            kind: null,
            after: null,
            limit: 1,
        });
        const rest = appearanceRepo.suggestions({
            tagId: "jane",
            rootIds: ["root"],
            lines: LINES,
            kind: null,
            after: { score: first.score, id: first.id },
            limit: 1,
        });

        expect([first.mediaId, rest[0].mediaId]).toEqual(["a", "b"]);
    });
});

describe("setting a suggestion aside", () => {
    const aside = (after: { score: number; id: string } | null = null) =>
        appearanceRepo.setAsideSuggestions({
            tagId: "jane",
            rootIds: ["root"],
            kind: null,
            after,
            limit: 50,
        });
    const held = () => aside().map((row) => row.mediaId);
    const setAside = (faces: string[]): string =>
        faceDecisionRepo.record(
            {
                actor: "user",
                userId: "someone",
                verdict: "later",
                tagId: "jane",
                surface: "review",
            },
            () => appearanceRepo.setAsideSuggestion(faces, "jane", "someone")
        ).decisionId!;

    it("moves them from the suggestions to those set aside, and back by asking again or undo", () => {
        const faces = person("a", "jane", 0.8);
        const first = setAside(faces);

        expect(suggested()).toEqual([]);
        expect(held()).toEqual(["a"]);
        expect(appearanceRepo.setAsidePerformers(["root"], null)).toEqual([
            { tagId: "jane", count: 1 },
        ]);
        expect(faceDecisionRepo.sampleFaceIds(first, 4)).toHaveLength(2);

        appearanceRepo.askSuggestionAgain(faces, "jane", "someone");
        expect([suggested(), held()]).toEqual([["a"], []]);
        expect(
            db.prepare(`SELECT "undoneAt" FROM "FaceDecision" WHERE "id" = ?`).pluck().get(first)
        ).not.toBeNull();

        faceDecisionRepo.undo(setAside(faces), "someone");
        expect([suggested(), held()]).toEqual([["a"], []]);
    });

    it("is of one performer, and stays put when the match moves, unscored and last", () => {
        setAside(person("a", "jane", 0.8));
        setAside(person("b", "jane", 0.7));
        db.prepare(`UPDATE "FaceAppearance" SET "matchTagId" = 'kim' WHERE "id" = 'p-a'`).run();

        expect(suggested("kim")).toEqual(["a"]);
        expect(aside().map((row) => [row.mediaId, row.score])).toEqual([
            ["b", 0.7],
            ["a", null],
        ]);
        expect(aside({ score: 0.7, id: "p-b" }).map((row) => row.mediaId)).toEqual(["a"]);
        expect(aside({ score: appearanceRepo.UNSCORED, id: "p-a" })).toEqual([]);
    });

    it("ends once they are decided, or the item is tagged, and survives the faces stage", () => {
        const them = person("a", "jane", 0.8);
        const not = person("b", "jane", 0.8);
        setAside(them);
        setAside(not);
        setAside(person("c", "jane", 0.8));

        appearanceRepo.confirmPerson(them, them[0], "jane", "someone");
        appearanceRepo.refusePerson(not, not[0], "jane", "someone");
        expect(held()).toEqual(["c"]);

        db.prepare(
            `INSERT INTO "MediaTag" ("id", "mediaId", "tagId", "source") VALUES ('t', 'c', 'jane', 'ai')`
        ).run();
        expect(held()).toEqual([]);

        faceRepo.replaceForMedia("c", [face(0), face(1)]);
        expect(db.prepare(`SELECT count(*) FROM "FaceSetAside"`).pluck().get()).toBe(2);
    });
});

describe("deciding about a person", () => {
    it("confirms all their faces, the later word over an earlier refusal", () => {
        const faces = person("a", "jane", 0.8);

        db.prepare(
            `INSERT INTO "FaceRefusal" ("faceId", "tagId", "how") VALUES (?, 'jane', 'inferred')`
        ).run(faces[1]);

        expect(appearanceRepo.confirmPerson(faces, faces[0], "jane", "someone")).toBe(2);
        expect(
            db
                .prepare(
                    `SELECT "decidedHow" FROM "Face" WHERE "mediaId" = 'a' ORDER BY "vectorIndex"`
                )
                .pluck()
                .all()
        ).toEqual(["shown", "inferred"]);
        expect(db.prepare(`SELECT count(*) FROM "FaceRefusal"`).pluck().get()).toBe(0);
    });

    it("refuses all their faces, the one shown as seen", () => {
        const faces = person("a", "jane", 0.8);

        expect(appearanceRepo.refusePerson(faces, faces[0], "jane", "someone")).toBe(2);
        expect(suggested()).toEqual([]);
    });
});

describe("a performer's Faces tab", () => {
    it("lists the people confirmed as them, and takes one back as not them", () => {
        const faces = person("a", "jane", 0.8);

        appearanceRepo.confirmPerson(faces, faces[0], "jane", "someone");

        const { rows, total } = appearanceRepo.confirmedPeople("jane", ["root"], 0, 10);

        expect(total).toBe(1);
        expect(rows[0]).toMatchObject({ mediaId: "a", moments: 2 });

        appearanceRepo.takeBackPerson(faces, faces[0], "jane", "someone");

        expect(appearanceRepo.confirmedPeople("jane", ["root"], 0, 10).total).toBe(0);
        expect(appearanceRepo.refusedPeople("jane", ["root"], false, 0, 10).total).toBe(1);
    });

    it("lists the people ruled out — those seen, or every one — and restores them", () => {
        const seen = person("a", "jane", 0.8);
        const unseen = person("b", "jane", 0.8);

        appearanceRepo.refusePerson(seen, seen[0], "jane", "someone");
        db.prepare(
            `INSERT INTO "FaceRefusal" ("faceId", "tagId", "how") VALUES (?, 'jane', 'inferred')`
        ).run(unseen[0]);

        expect(appearanceRepo.refusedPeople("jane", ["root"], false, 0, 10).total).toBe(1);
        expect(appearanceRepo.refusedPeople("jane", ["root"], true, 0, 10).total).toBe(2);

        appearanceRepo.restorePerson(seen, "jane");

        expect(appearanceRepo.refusedPeople("jane", ["root"], false, 0, 10).total).toBe(0);
    });

    it("lists their own items with nobody confirmed, tagged by hand and not by a face", () => {
        person("mine", "jane", 0.3);
        person("auto", "jane", 0.8);
        const done = person("done", "jane", 0.8);

        for (const [mediaId, source] of [
            ["mine", "user"],
            ["auto", "ai"],
            ["done", "user"],
        ]) {
            db.prepare(
                `INSERT INTO "MediaTag" ("id", "mediaId", "tagId", "source") VALUES (?, ?, 'jane', ?)`
            ).run(`t-${mediaId}`, mediaId, source);
        }
        appearanceRepo.confirmPerson(done, done[0], "jane", "someone");

        const { mediaIds, total } = appearanceRepo.unconfirmedItems("jane", ["root"], 0, 10);

        expect(mediaIds).toEqual(["mine"]);
        expect(total).toBe(1);
        expect(appearanceRepo.peopleOn(mediaIds)).toEqual([
            expect.objectContaining({ mediaId: "mine", moments: 2 }),
        ]);
    });
});

describe("settled by a tag (§5f)", () => {
    const tagged = (mediaId: string, source: string): void => {
        db.prepare(
            `INSERT INTO "MediaTag" ("id", "mediaId", "tagId", "source") VALUES (?, ?, 'jane', ?)`
        ).run(`t-${mediaId}`, mediaId, source);
    };
    const settled = (): string[] =>
        appearanceRepo.settledPeople("jane", ["root"], 0, 10).rows.map((row) => row.mediaId);

    it("takes somebody to be who their item is tagged with, however it was tagged", () => {
        for (const [id, score, source] of [
            ["hand", 0.6, "user"],
            ["text", 0.36, "ocr"],
            ["face", 0.8, "ai"],
            ["faint", 0.34, "user"],
        ] as const) {
            person(id, "jane", score);
            tagged(id, source);
        }
        person("untagged", "jane", 0.8);
        person("small", "jane", 0.5, { legible: false });
        tagged("small", "ocr");

        // The least alike first.
        expect(settled()).toEqual(["text", "small", "hand", "face"]);
        expect(appearanceRepo.unconfirmedItems("jane", ["root"], 0, 10).mediaIds).toEqual([
            "faint",
        ]);
        expect(appearanceRepo.itemPeople("hand")[0].settledTagId).toBe("jane");
        expect(appearanceRepo.itemPeople("untagged")[0].settledTagId).toBeNull();
        // Their picture may be chosen from any of those, with nobody confirmed.
        const { faces, total } = faceRepo.everyFaceOf("jane", ["root"], 10, 0);
        expect(new Set(faces.map((face) => face.mediaId))).toEqual(
            new Set(["hand", "text", "small", "face"])
        );
        expect(total).toBe(8);
    });

    it("is open again once the tag goes or somebody says not them", () => {
        const faces = person("a", "jane", 0.6);
        person("b", "jane", 0.6);
        tagged("a", "user");
        tagged("b", "user");
        expect(settled()).toHaveLength(2);

        appearanceRepo.takeBackPerson(faces, faces[0], "jane", "someone");
        expect(settled()).toEqual(["b"]);
        expect(appearanceRepo.unconfirmedItems("jane", ["root"], 0, 10).mediaIds).toEqual(["a"]);

        db.prepare(`DELETE FROM "MediaTag" WHERE "mediaId" = 'b'`).run();
        expect(settled()).toEqual([]);
    });

    it("takes one face on an item of one performer to be them, on its page alone", () => {
        const who = (id: string) => appearanceRepo.itemPeople(id)[0].settledTagId;
        const faces = person("a", "kim", 0.39);
        tagged("a", "filename");

        expect(who("a")).toBe("jane");
        // Not settled elsewhere: their Faces tab still offers it.
        expect(settled()).toEqual([]);
        expect(appearanceRepo.unconfirmedItems("jane", ["root"], 0, 10).mediaIds).toEqual(["a"]);

        // Nobody's match at all; clearly somebody else; tagged only by a face.
        person("none", "jane", 0, { matchTagId: null, score: null, second: null });
        tagged("none", "user");
        expect(who("none")).toBe("jane");
        person("other", "kim", 0.45);
        tagged("other", "user");
        expect(who("other")).toBeNull();
        person("app", "jane", 0.3);
        tagged("app", "ai");
        expect(who("app")).toBeNull();

        // A second performer tagged, or a second person seen, leaves it open.
        const second = db.prepare(
            `INSERT INTO "MediaTag" ("id", "mediaId", "tagId", "source") VALUES ('k', 'none', 'kim', 'user')`
        );
        second.run();
        expect(who("none")).toBeNull();
        db.prepare(`DELETE FROM "MediaTag" WHERE "id" = 'k'`).run();
        db.prepare(
            `INSERT INTO "FaceAppearance" ("id", "mediaId", "faceCount", "bestFaceId") VALUES ('x', 'none', 1, 'x')`
        ).run();
        expect(appearanceRepo.itemPeople("none").map((row) => row.settledTagId)).toEqual([
            null,
            null,
        ]);

        // "Not their face", said of it.
        appearanceRepo.takeBackPerson(faces, faces[0], "jane", "someone");
        expect(who("a")).toBeNull();
    });

    it("is nobody new", () => {
        person("a", "jane", 0.38, { newPersonId: "np" });
        person("b", "jane", 0.38, { newPersonId: "np" });
        tagged("a", "user");

        expect(appearanceRepo.newPeople(["root"], 1, 0, 10).rows).toEqual([
            { newPersonId: "np", items: 1 },
        ]);
        expect(
            appearanceRepo.newPersonPeople(["np"], ["root"], 5).map((row) => row.mediaId)
        ).toEqual(["b"]);
    });
});

describe("people in this item", () => {
    it("says who each person was matched to, who they are confirmed as, and what was refused", () => {
        const faces = person("a", "jane", 0.8);

        expect(appearanceRepo.itemPeople("a")).toEqual([
            expect.objectContaining({
                matchTagId: "jane",
                confirmedTagId: null,
                refusedMatch: 0,
                legible: 1,
                moments: 2,
            }),
        ]);

        appearanceRepo.refusePerson(faces, faces[0], "jane", "someone");

        expect(appearanceRepo.itemPeople("a")[0].refusedMatch).toBe(1);

        appearanceRepo.confirmPerson(faces, faces[0], "kim", "someone");

        expect(appearanceRepo.itemPeople("a")[0].confirmedTagId).toBe("kim");
    });

    it("says who is set aside; asked again, only those faces are let go of", () => {
        const a = person("a", "jane", 0.3);
        const b = person("b", "jane", 0.3);

        expect(appearanceRepo.refusedTagsOf(a)).toEqual([]);
        appearanceRepo.refusePerson(a, a[0], "kim", "someone");
        expect(appearanceRepo.refusedTagsOf(a)).toEqual(["kim"]);

        const { decisionId } = faceDecisionRepo.record(
            { actor: "user", userId: "someone", verdict: "later", tagId: null, surface: "item" },
            () => appearanceRepo.setAsidePeople([...a, ...b], "someone")
        );

        expect(appearanceRepo.itemPeople("a")[0].setAside).toBe(1);
        // One press set both aside: it holds b's two faces besides a's.
        expect(appearanceRepo.setAsideDecisions(a)).toEqual([{ decisionId, elsewhere: 2 }]);
        expect(appearanceRepo.unsetAsidePeople(a)).toBe(2);
        expect(appearanceRepo.itemPeople("a")[0].setAside).toBe(0);
        expect(appearanceRepo.itemPeople("b")[0].setAside).toBe(1);
    });
});

describe("new people", () => {
    /** A person matching nobody, on an item of their own, gathered as `newPersonId`. */
    const stranger = (mediaId: string, newPersonId: string): string[] =>
        person(mediaId, "jane", 0.2, { matchTagId: null, score: null, second: null, newPersonId });

    it("lists the gatherings on enough items, the most first, and their people", () => {
        for (const id of ["a1", "a2", "a3", "a4"]) stranger(id, "np-a");
        for (const id of ["b1", "b2", "b3"]) stranger(id, "np-b");
        for (const id of ["c1", "c2"]) stranger(id, "np-c");

        const { rows, total } = appearanceRepo.newPeople(["root"], 3, 0, 10);

        expect(rows).toEqual([
            { newPersonId: "np-a", items: 4 },
            { newPersonId: "np-b", items: 3 },
        ]);
        expect(total).toBe(2);
        expect(
            appearanceRepo.newPersonPeople(["np-a"], ["root"], 2).map((row) => row.newPersonId)
        ).toEqual(["np-a", "np-a"]);
    });

    it("says how many other items somebody in an item is in, leaving out those decided", () => {
        for (const id of ["a1", "a2", "a3"]) stranger(id, "np-a");
        const named = stranger("a4", "np-a");
        stranger("b1", "np-b");

        appearanceRepo.confirmPerson(named, named[0], "kim", "someone");

        expect(appearanceRepo.newPeopleOnItem("a1", ["root"])).toMatchObject([
            { newPersonId: "np-a", items: 2 },
        ]);
        expect(appearanceRepo.newPeopleOnItem("b1", ["root"])).toEqual([]);
        expect(appearanceRepo.newPeopleOnItem("a1", ["elsewhere"])).toEqual([]);
    });

    it("leaves out people somebody named, put off, or took out", () => {
        const named = stranger("a1", "np-a");
        const later = stranger("a2", "np-a");
        const out = stranger("a3", "np-a");
        stranger("a4", "np-a");

        appearanceRepo.confirmPerson(named, named[0], "kim", "someone");
        appearanceRepo.setAsidePeople(later, "someone");
        appearanceRepo.scatterPeople(out, "someone");

        expect(appearanceRepo.newPeople(["root"], 1, 0, 10).rows).toEqual([
            { newPersonId: "np-a", items: 1 },
        ]);
    });

    it("names each card's file and its library", () => {
        stranger("a1", "np-a");

        expect(mediaRepo.filesOf(["a1", "a1", "gone"])).toEqual([
            { id: "a1", relPath: "a1.mp4", rootLabel: "Media" },
        ]);
    });

    it("finds the performers their items name: tagged, or in the item's text", () => {
        const confirmedHere = stranger("a1", "np-a");
        stranger("a2", "np-a");
        stranger("a3", "np-a");

        const tag = (mediaId: string, tagId: string): void => {
            db.prepare(
                `INSERT INTO "MediaTag" ("id", "mediaId", "tagId", "source")
                 VALUES (?, ?, ?, 'user')`
            ).run(`${mediaId}-${tagId}`, mediaId, tagId);
        };
        const mention = (mediaId: string, tagId: string, field: string): void => {
            db.prepare(
                `INSERT INTO "MediaMention" ("mediaId", "tagId", "field") VALUES (?, ?, ?)`
            ).run(mediaId, tagId, field);
        };

        tag("a2", "jane");
        mention("a3", "jane", "filename");
        mention("a3", "jane", "screen");
        // On a1 Kim is somebody else there, confirmed on another face: not a clue about this one.
        tag("a1", "kim");
        faceRepo.replaceForMedia("a1", [face(0), face(1), face(2)]);
        db.prepare(
            `UPDATE "Face" SET "tagId" = 'kim' WHERE "mediaId" = 'a1' AND "vectorIndex" = 2`
        ).run();

        expect(confirmedHere).toHaveLength(2);
        expect(
            appearanceRepo
                .namesOnItems(["a1", "a2", "a3"])
                .map((row) => `${row.mediaId}:${row.tagId}:${row.source}`)
                .sort()
        ).toEqual(["a2:jane:tagged", "a3:jane:filename", "a3:jane:screen"]);
    });

    it("keeps a face set aside a stranger to the run, and only a confirmed one not", () => {
        const set = stranger("a1", "np-a");
        const named = stranger("a2", "np-a");

        appearanceRepo.setAsidePeople(set, "someone");
        db.prepare(`UPDATE "Face" SET "tagId" = 'jane' WHERE "id" = ?`).run(named[0]);

        const confirmed = new Map(
            appearanceRepo.sourceFaces(["a1", "a2"]).map((face) => [face.id, face.confirmed])
        );

        expect(confirmed.get(set[0])).toBe(0);
        expect(confirmed.get(named[0])).toBe(1);
    });

    it("lists who was set aside a press at a time, the most items first, until named or asked again", () => {
        const a = stranger("a1", "np-a");
        const b = stranger("a2", "np-a");
        const c = stranger("b1", "np-b");

        const first = faceDecisionRepo.record(
            { actor: "user", userId: "someone", verdict: "later", tagId: null, surface: "review" },
            () => appearanceRepo.setAsidePeople([...a, ...b], "someone")
        );
        db.prepare(
            `UPDATE "FaceDecision" SET "createdAt" = '2026-01-01 00:00:00' WHERE "id" = ?`
        ).run(first.decisionId);
        const second = faceDecisionRepo.record(
            { actor: "user", userId: "someone", verdict: "later", tagId: null, surface: "item" },
            () => appearanceRepo.setAsidePeople(c, "someone")
        );

        // The first press holds two items, the later one one: the most items come first.
        const page = appearanceRepo.setAsidePeopleByPress(["root"], 0, 1);

        expect(page.more).toBe(true);
        expect(page.rows.map((row) => row.decisionId)).toEqual([
            first.decisionId,
            first.decisionId,
        ]);
        expect(page.rows.map((row) => row.mediaId).sort()).toEqual(["a1", "a2"]);

        const next = appearanceRepo.setAsidePeopleByPress(["root"], 1, 1);

        expect(next.more).toBe(false);
        expect(next.rows.map((row) => [row.decisionId, row.mediaId])).toEqual([
            [second.decisionId, "b1"],
        ]);

        // Named since, or asked again: no longer set aside.
        appearanceRepo.confirmPerson(a, a[0], "kim", "someone");
        appearanceRepo.unsetAsidePeople(c);
        expect(
            appearanceRepo.setAsidePeopleByPress(["root"], 0, 10).rows.map((row) => row.mediaId)
        ).toEqual(["a2"]);
    });
});
