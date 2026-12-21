import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AuthContext } from "../auth/withAuth";

/**
 * Sending a clear-out to the bin (§10j): who may, what each batch takes, and putting a whole one
 * back. The pile's own rules are tested against the database in `clearOutRepo.test.ts`.
 */

interface Send {
    id: string;
    userId: string;
    domain: string;
    kind: "pile" | "performer";
    tagId: string | null;
    paramsJson: string;
    itemCount: number;
    bytes: number;
}

let sends: Map<string, Send>;
let pile: { id: string; bytes: number }[];
let trashed: { mediaId: string; clearOutId?: string }[];
let refuse: Set<string>;
let restored: string[];

const performerRow = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    title: null,
    relPath: `${id}.mp4`,
    kind: "video",
    bytes: 10,
    rating: null,
    favorite: null,
    seen: 0,
    shared: 0,
    alwaysKeep: 0,
    hasClip: 0,
    hasKeyword: 0,
    coverPath: null,
    coverGeneratedAt: null,
    ...over,
});

let performerRows: ReturnType<typeof performerRow>[];

vi.mock("@private-stock/db", () => ({
    clearOutRepo: {
        pileSummary: () => ({
            goes: pile.length,
            goesBytes: pile.reduce((sum, item) => sum + item.bytes, 0),
            keptFavPerformer: 0,
            keptClips: 0,
            keptKeywords: 0,
            keptAlways: 0,
        }),
        pileGoesAfter: (
            _userId: string,
            _roots: string[],
            _switches: unknown,
            cursor: string | null,
            limit: number
        ) =>
            pile
                .filter((item) => cursor === null || item.id > cursor)
                .filter((item) => !trashed.some((done) => done.mediaId === item.id))
                .slice(0, limit),
        performerItems: () => performerRows,
        create: (input: Omit<Send, "id" | "itemCount" | "bytes">) => {
            const id = `s${sends.size + 1}`;

            sends.set(id, { ...input, id, itemCount: 0, bytes: 0 });

            return id;
        },
        findById: (id: string) => sends.get(id),
        addProgress: (id: string, items: number, bytes: number) => {
            const send = sends.get(id)!;

            send.itemCount += items;
            send.bytes += bytes;
        },
        finish: () => undefined,
        openEntries: () => [
            { id: "e1", mediaId: "m1", fileId: "f1" },
            { id: "e2", mediaId: "m2", fileId: "f2" },
        ],
    },
    mediaRepo: { findDetail: () => ({}) },
    tagRepo: {
        findById: (id: string) =>
            id === "p1"
                ? {
                      id: "p1",
                      kind: "performer",
                      name: "Performer One",
                      ownerId: null,
                      domain: "cellar",
                  }
                : undefined,
    },
    trashRepo: {
        enqueueMove: (_kind: string, entryId: string) => restored.push(entryId),
    },
}));

vi.mock("./artService", () => ({ coverUrl: () => null }));

vi.mock("./trashService", () => ({
    loadTrashSettings: () => ({ retentionDays: 7 }),
    trashMedia: async (mediaId: string, _auth: unknown, options: { clearOutId?: string }) => {
        if (refuse.has(mediaId)) throw new Error("This item is in a read-only root");

        trashed.push({ mediaId, clearOutId: options.clearOutId });

        return { entryId: `e-${mediaId}`, merged: null };
    },
}));

const { restoreClearOut, runBatch, startClearOut } = await import("./clearOutService");

const auth = (scopes: AuthContext["scopes"] = ["admin", "delete"], userId = "u1"): AuthContext => ({
    userId,
    email: "a@b.c",
    displayName: "Admin",
    scopes,
    accessibleRootIds: ["r1"],
    domain: "cellar",
    tokenEpoch: 1,
});

const SWITCHES = { favPerformer: true, clips: true, keywords: true };

beforeEach(() => {
    sends = new Map();
    pile = [];
    trashed = [];
    refuse = new Set();
    restored = [];
    performerRows = [];
});

describe("who may clear out", () => {
    it("needs deletion as well as administration to send", () => {
        expect(() => startClearOut({ kind: "pile", switches: SWITCHES }, auth(["admin"]))).toThrow(
            /permission to delete/
        );
    });

    it("lets nobody continue someone else's send", async () => {
        const { id } = startClearOut({ kind: "pile", switches: SWITCHES }, auth());

        await expect(runBatch(id, null, auth(["admin", "delete"], "u2"))).rejects.toThrow(
            /not found/
        );
    });
});

describe("sending a pile", () => {
    it("trashes it in batches of fifty, recorded against the send", async () => {
        pile = Array.from({ length: 60 }, (_, i) => ({
            id: `m${String(i).padStart(2, "0")}`,
            bytes: 1,
        }));

        const start = startClearOut({ kind: "pile", switches: SWITCHES }, auth());
        expect(start).toMatchObject({ planned: 60, plannedBytes: 60 });

        const first = await runBatch(start.id, null, auth());
        expect(first).toMatchObject({ trashed: 50, done: false, cursor: "m49" });

        const second = await runBatch(start.id, first.cursor, auth());
        expect(second).toMatchObject({ trashed: 10, done: true, totalTrashed: 60, totalBytes: 60 });
        expect(new Set(trashed.map((item) => item.clearOutId))).toEqual(new Set([start.id]));
    });

    it("reports a refusal and moves on past it", async () => {
        pile = [
            { id: "a", bytes: 1 },
            { id: "b", bytes: 1 },
        ];
        refuse.add("a");

        const { id } = startClearOut({ kind: "pile", switches: SWITCHES }, auth());
        const batch = await runBatch(id, null, auth());

        expect(batch.trashed).toBe(1);
        expect(batch.failed).toEqual([
            { mediaId: "a", reason: "This item is in a read-only root" },
        ]);
        expect(batch.cursor).toBe("b");
    });
});

describe("nuking a performer", () => {
    it("sends what is theirs alone and keeps 3★+, favourites and shared items", async () => {
        performerRows = [
            performerRow("unseen"),
            performerRow("thin", { rating: 2, seen: 1 }),
            performerRow("good", { rating: 4, seen: 1 }),
            performerRow("loved", { favorite: 1 }),
            performerRow("duo", { shared: 1 }),
        ];

        const start = startClearOut(
            {
                kind: "performer",
                tagId: "p1",
                reach: { everythingSolo: false, favouritesToo: false },
                moveToGoes: [],
                moveToStays: [],
            },
            auth()
        );
        expect(start.planned).toBe(2);
        expect(sends.get(start.id)?.kind).toBe("performer");

        await runBatch(start.id, null, auth());
        expect(trashed.map((item) => item.mediaId).sort()).toEqual(["thin", "unseen"]);
    });

    it("follows the reach and the tiles moved by hand", () => {
        performerRows = [
            performerRow("good", { rating: 4 }),
            performerRow("loved", { favorite: 1 }),
            performerRow("unseen"),
        ];

        expect(
            startClearOut(
                {
                    kind: "performer",
                    tagId: "p1",
                    reach: { everythingSolo: true, favouritesToo: false },
                    moveToGoes: [],
                    moveToStays: ["unseen"],
                },
                auth()
            ).planned
        ).toBe(1);
    });

    it("refuses a tag that is not a public performer of this room", () => {
        expect(() =>
            startClearOut(
                {
                    kind: "performer",
                    tagId: "nobody",
                    reach: { everythingSolo: false, favouritesToo: false },
                    moveToGoes: [],
                    moveToStays: [],
                },
                auth()
            )
        ).toThrow(/Performer not found/);
    });
});

describe("restoring a clear-out whole", () => {
    it("queues a restore for every entry still in the bin", () => {
        const { id } = startClearOut({ kind: "pile", switches: SWITCHES }, auth());

        expect(restoreClearOut(id, auth())).toEqual({ queued: 2 });
        expect(restored).toEqual(["e1", "e2"]);
    });
});
