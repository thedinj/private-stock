import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AuthContext } from "../auth/withAuth";

/**
 * New people (§5f "New people"): a page of gatherings with their cards, and what naming, "not one
 * person" and "later" write.
 */

const state = vi.hoisted(() => ({
    decisions: [] as Record<string, unknown>[],
    calls: [] as unknown[][],
    names: [] as { tagId: string; mediaId: string; source: string }[],
    gone: false,
}));

vi.mock("@private-stock/db", () => ({
    // The files the cards name (§5f): each item in a folder of its own name.
    mediaRepo: {
        filesOf: (ids: string[]) =>
            ids.map((id) => ({ id, relPath: `${id}/${id}.mp4`, rootLabel: "Films" })),
    },
    db: { transaction: <T>(fn: () => T) => fn },
    faceDecisionRepo: {
        record: (decision: Record<string, unknown>, write: () => unknown) => {
            state.decisions.push(decision);
            return { decisionId: "d1", result: write() };
        },
        nameActive: (tagId: string) => state.calls.push(["named", tagId]),
        undo: (decisionId: string) => {
            state.calls.push(["undo", decisionId]);
            return { faces: 2 };
        },
    },
    appearanceRepo: {
        newPeople: () => ({ rows: [{ newPersonId: "np", items: 5 }], total: 1 }),
        newPersonPeople: () =>
            state.gone
                ? []
                : [
                      {
                          id: "p1",
                          newPersonId: "np",
                          mediaId: "m1",
                          kind: "video",
                          title: "One",
                          bestFaceId: "f1",
                          moments: 3,
                      },
                  ],
        namesOnItems: () => state.names,
        setAsidePeopleByPress: () => ({
            rows: [
                {
                    decisionId: "d9",
                    decidedAt: "2026-12-01 10:00:00",
                    id: "p1",
                    mediaId: "m1",
                    kind: "video",
                    title: "One",
                    bestFaceId: "f1",
                    moments: 3,
                },
            ],
            more: true,
        }),
        setAsideDecisions: () => [{ decisionId: "d9", elsewhere: 0 }],
        unsetAsidePeople: (...args: unknown[]) => {
            state.calls.push(["unset", ...args]);
            return 0;
        },
        appearanceFaces: () => [
            { appearanceId: "p1", id: "f1", mediaId: "m1" },
            { appearanceId: "p1", id: "f2", mediaId: "m1" },
        ],
        facesOnItem: (_mediaId: string, faceIds: string[]) => faceIds,
        confirmPerson: (...args: unknown[]) => state.calls.push(["confirm", ...args]),
        scatterPeople: (...args: unknown[]) => {
            state.calls.push(["scatter", ...args]);
            return 2;
        },
        setAsidePeople: (...args: unknown[]) => {
            state.calls.push(["later", ...args]);
            return 2;
        },
    },
    jobRepo: { enqueueKind: () => undefined },
    searchRepo: { requestReindex: () => undefined },
    tagBatchRepo: {
        applyAssignments: (input: { assignments: unknown[] }) => {
            state.calls.push(["tag", input.assignments]);
            return { batchId: "b1", assigned: input.assignments.length };
        },
    },
    tagRepo: {
        aliasesByTag: () => new Map(),
        ensureTag: () => "new",
        coinMysteryPerformer: (...args: unknown[]) => {
            state.calls.push(["mystery", ...args]);
            return "new";
        },
        resolveName: () => undefined,
        findById: (id: string) => ({
            id,
            kind: "performer",
            name: id === "jane" ? "Jane" : id === "kim" ? "Kim" : "New One",
            ownerId: null,
            domain: "cellar",
        }),
    },
}));

vi.mock("./ocrMatchHooks", () => ({ vocabularyChanged: () => undefined }));

vi.mock("./faceService", () => ({
    confirmationsChanged: () => undefined,
    reviewFace: (face: { id: string; mediaId: string }) => [
        { ...face, crop: { url: "u", rect: {}, frame: {} }, kind: "video", atMs: 0, box: {} },
    ],
}));

vi.mock("./mediaService", () => ({
    lookupMedia: (ids: string[]) => ({
        items: ids.filter((id) => id !== "hidden").map((id) => ({ id })),
    }),
}));

const { decideNewPeople, newPeople, newPerson, setAside } = await import("./newPeopleService");

const admin: AuthContext = {
    userId: "u1",
    email: "u1@example.test",
    displayName: "U",
    scopes: ["admin"],
    accessibleRootIds: ["r1"],
    domain: "cellar",
    tokenEpoch: 0,
};

const people = [{ mediaId: "m1", faceIds: ["f1", "f2"], shownFaceId: "f1" }];

beforeEach(() => {
    state.decisions = [];
    state.calls = [];
    state.names = [];
    state.gone = false;
});

describe("new people", () => {
    it("lists each gathering as a row, and opens one with a card for each item", () => {
        expect(newPeople({ page: 0, limit: 20 }, admin).people).toEqual([
            expect.objectContaining({ id: "np", items: 5, clue: null }),
        ]);
        expect(newPerson("np", admin)).toEqual(
            expect.objectContaining({
                id: "np",
                items: 1,
                cards: [
                    expect.objectContaining({
                        id: "p1",
                        faceIds: ["f1", "f2"],
                        // Named by its file, whole, under its folders.
                        file: { name: "m1.mp4", folders: ["Films", "m1"] },
                    }),
                ],
            })
        );
        expect(() => newPeople({ page: 0, limit: 6 }, { ...admin, scopes: [] })).toThrow(
            /administrator/
        );
    });

    it("names them — tagging the items and confirming the faces — as one decision", () => {
        expect(
            decideNewPeople(
                { action: "name", performer: { by: "name", name: "New One" }, people },
                admin
            )
        ).toEqual({
            changed: 1,
            tagId: "new",
            name: "New One",
        });
        expect(state.decisions).toEqual([expect.objectContaining({ verdict: "is" })]);
        expect(state.calls.map((call) => call[0])).toEqual(["named", "confirm", "tag"]);
    });

    it("groups them without a name: a new performer nobody can name yet", () => {
        const result = decideNewPeople(
            { action: "name", performer: { by: "unnamed" }, people },
            admin
        );

        expect(result).toMatchObject({ changed: 1, tagId: "new" });
        expect(state.calls[0]).toEqual(["mystery", "cellar", "u1"]);
        expect(state.calls.map((call) => call[0])).toEqual(["mystery", "named", "confirm", "tag"]);
    });

    it("takes them out, or puts them off, and says when nothing is left to decide", () => {
        decideNewPeople({ action: "notOnePerson", people }, admin);
        decideNewPeople({ action: "later", people }, admin);

        expect(state.decisions.map((d) => d.verdict)).toEqual(["notOnePerson", "later"]);
        expect(() =>
            decideNewPeople(
                { action: "later", people: [{ ...people[0], mediaId: "hidden" }] },
                admin
            )
        ).toThrow(/any more/);
    });

    it("names them as a performer picked from what their items carry", () => {
        expect(
            decideNewPeople(
                { action: "name", performer: { by: "id", tagId: "jane" }, people },
                admin
            )
        ).toEqual({ changed: 1, tagId: "jane", name: "Jane" });
        expect(state.decisions).toEqual([
            expect.objectContaining({ verdict: "is", tagId: "jane" }),
        ]);
    });

    it("offers the names their items carry, the most items first, with how", () => {
        state.names = [
            { tagId: "jane", mediaId: "m1", source: "tagged" },
            { tagId: "jane", mediaId: "m1", source: "filename" },
            { tagId: "kim", mediaId: "m1", source: "screen" },
        ];

        expect(newPerson("np", admin).clues).toEqual([
            {
                tagId: "jane",
                name: "Jane",
                items: 1,
                sources: ["tagged", "filename"],
                matchedAlias: null,
            },
            { tagId: "kim", name: "Kim", items: 1, sources: ["screen"], matchedAlias: null },
        ]);
        expect(newPeople({ page: 0, limit: 20 }, admin).people[0]).toMatchObject({
            id: "np",
            face: expect.objectContaining({ id: "f1" }),
            clue: expect.objectContaining({ tagId: "jane" }),
        });
    });

    it("says a person opened from an older list has changed", () => {
        state.gone = true;

        expect(() => newPerson("np", admin)).toThrow(/has changed/);
    });

    it("lists who was set aside a press at a time, and asks about them again", () => {
        const page = setAside({ offset: 8, limit: 8 }, admin);

        expect(page.people).toEqual([
            expect.objectContaining({ id: "d9", cards: [expect.objectContaining({ id: "p1" })] }),
        ]);
        expect(page.next).toBe(16);

        // A press that set aside only them is undone, as History's Undo would.
        expect(decideNewPeople({ action: "askAgain", people }, admin).changed).toBe(2);
        expect(state.calls.map((call) => call[0])).toEqual(["undo", "unset"]);
        expect(state.decisions).toEqual([]);
    });
});
