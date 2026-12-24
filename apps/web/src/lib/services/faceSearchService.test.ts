import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
    addedFaceRelPath,
    decodeVectorFile,
    encodeVectorFile,
    faceFrameRelPath,
    quantize,
} from "@private-stock/core";

import type { AuthContext } from "../auth/withAuth";

/**
 * Who is this?, named (§5f "Who is this?"): what one save writes — the video asked from always
 * tagged and its person confirmed when the search found them there, the candidates said to be them
 * tagged and confirmed, those said not to be refused — as one decision.
 */

const state = vi.hoisted(() => ({
    decisions: [] as Record<string, unknown>[],
    calls: [] as unknown[][],
    self: { vectorIndex: 0, score: 0.6 } as { vectorIndex: number; score: number } | null,
    performers: [] as { tagId: string; score: number }[],
    ownTag: null as string | null,
    /** The person the stored face is part of: null for one seen only once. */
    ownPerson: "ownPerson" as string | null,
    /** The face added from this frame already, if one was. */
    addedHere: null as { id: string; tagId: string | null } | null,
    kept: true,
    failTag: false,
    dataDir: "",
    confirmed: {} as Record<string, string>,
    tags: {} as Record<string, string[]>,
    matches: [] as { mediaId: string; vectorIndex: number; score: number }[],
}));

const NAMES: Record<string, string> = { jane: "Jane", ann: "Ann", coined: "Jane Doe" };

vi.mock("@private-stock/db", async () => {
    const { readPlanMock } = await import("./readPlanMock");
    const mocked = {
        // The search's matches read the items as rows, as `lookupMedia` would show them.
        mediaRepo: {
            listByIds: (ids: string[]) =>
                ids.filter((id) => id !== "hidden").map((id) => ({ id, kind: "video", title: id })),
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
        },
        faceSearchRepo: {
            find: (id: string) =>
                id === "s1" || id === "upload"
                    ? {
                          id,
                          // An uploaded picture's search has no item, and is its uploader's.
                          mediaId: id === "upload" ? null : "src",
                          requestedByUserId: id === "upload" ? "viewer" : "u1",
                          atMs: 1000,
                          state: "done",
                          error: null,
                          resultJson: JSON.stringify([
                              {
                                  x: 0.1,
                                  y: 0.1,
                                  w: 0.2,
                                  h: 0.3,
                                  self: id === "upload" ? null : state.self,
                                  performers: state.performers,
                                  matches: state.matches,
                                  ...(state.kept
                                      ? {
                                            kept: {
                                                vectorIndex: 1,
                                                eyes: 40,
                                                score: 0.9,
                                                width: 1600,
                                                height: 900,
                                            },
                                        }
                                      : {}),
                              },
                          ]),
                      }
                    : undefined,
            requeueIfStranded: () => undefined,
            start: (mediaId: string, atMs: number, _userId: string, fromFaces?: unknown) => {
                state.calls.push(
                    fromFaces ? ["start", mediaId, atMs, fromFaces] : ["start", mediaId, atMs]
                );
                return "s1";
            },
        },
        faceRepo: {
            addedFaceAt: () => state.addedHere ?? undefined,
            addFace: (face: { id: string }) => state.calls.push(["add", face]),
            vectorRefs: (faceIds: string[]) =>
                faceIds.map((id) => ({ mediaId: id.split("-")[0], vectorIndex: 0 })),
            shownFacesAt: (at: { mediaId: string; vectorIndex: number }[]) =>
                at.map((face) => ({
                    ...face,
                    id: "own",
                    kind: "video",
                    appearanceId: face.mediaId === "src" ? state.ownPerson : "ownPerson",
                    tagId:
                        face.mediaId === "src"
                            ? state.ownTag
                            : (state.confirmed[face.mediaId] ?? null),
                })),
        },
        appearanceRepo: {
            appearanceFaces: () => [
                { appearanceId: "ownPerson", id: "own" },
                { appearanceId: "ownPerson", id: "own2" },
            ],
            facesOnItem: (_mediaId: string, faceIds: string[]) => faceIds,
            confirmPerson: (...args: unknown[]) => state.calls.push(["confirm", ...args]),
            refusePerson: (...args: unknown[]) => state.calls.push(["refuse", ...args]),
        },
        searchRepo: { requestReindex: () => undefined },
        tagBatchRepo: {
            applyAssignments: (input: { assignments: unknown[]; summary: string }) => {
                if (state.failTag) throw new Error("disk full");
                state.calls.push(["tag", input.assignments, input.summary]);
                return { batchId: "b1", assigned: input.assignments.length };
            },
        },
        tagRepo: {
            ensureTag: () => "coined",
            coinMysteryPerformer: () => "coined",
            resolveName: (_kind: string, name: string) =>
                Object.entries(NAMES).some(([id, known]) => id !== "coined" && known === name)
                    ? { via: "name" }
                    : undefined,
            findById: (id: string) =>
                NAMES[id]
                    ? { id, kind: "performer", name: NAMES[id], ownerId: null, domain: "cellar" }
                    : undefined,
            listForMediaIds: (ids: string[]) =>
                ids.flatMap((mediaId) =>
                    (state.tags[mediaId] ?? []).map((tagId) => ({
                        mediaId,
                        tagId,
                        name: NAMES[tagId],
                        kind: "performer",
                    }))
                ),
        },
    };

    return {
        ...mocked,
        ...(await readPlanMock({
            mediaRepo: mocked.mediaRepo,
            tagRepo: mocked.tagRepo,
            faceRepo: mocked.faceRepo,
            faceSearchRepo: mocked.faceSearchRepo,
            appearanceRepo: mocked.appearanceRepo,
        })),
    };
});

vi.mock("@private-stock/core/server", async (original) => ({
    ...(await original<typeof import("@private-stock/core/server")>()),
    loadConfig: () => ({ dataDir: state.dataDir }),
}));

vi.mock("./ocrMatchHooks", () => ({
    vocabularyChanged: (kind: string) => state.calls.push(["vocabulary", kind]),
}));

vi.mock("./faceService", () => ({
    confirmationsChanged: () => undefined,
    reviewFace: (face: { id: string; mediaId: string }) => [{ id: face.id, mediaId: face.mediaId }],
}));

vi.mock("./mediaService", () => ({
    lookupMedia: (ids: string[]) => ({
        items: ids
            .filter((id) => id !== "hidden")
            .map((id) => ({ id, kind: id.startsWith("photo") ? "image" : "video", title: id })),
    }),
    toListItem: (row: { id: string; kind: string; title: string }) => row,
}));

const { faceSearch, faceSearchMatches, nameFromSearch, startElsewhere, startFaceSearch } =
    await import("./faceSearchService");

const admin: AuthContext = {
    userId: "u1",
    email: "u1@example.test",
    displayName: "U",
    scopes: ["admin"],
    accessibleRootIds: ["r1"],
    domain: "cellar",
    tokenEpoch: 0,
};

const person = (mediaId: string, verdict: "is" | "isNot") => ({
    mediaId,
    faceIds: [`${mediaId}-a`, `${mediaId}-b`],
    shownFaceId: `${mediaId}-a`,
    verdict,
});

state.dataDir = mkdtempSync(path.join(tmpdir(), "ps-face-search-service-"));

afterAll(() => rmSync(state.dataDir, { recursive: true, force: true }));

const dataFile = (relPath: string): string => path.join(state.dataDir, relPath);

/** What the worker leaves of a search: its frame, and the vectors of the two faces on it. */
const keepFrame = (): void => {
    mkdirSync(path.dirname(dataFile(faceFrameRelPath("s1", "vec"))), { recursive: true });
    writeFileSync(dataFile(faceFrameRelPath("s1", "webp")), "frame");
    writeFileSync(
        dataFile(faceFrameRelPath("s1", "vec")),
        encodeVectorFile({
            model: "m",
            stageVersion: 1,
            dims: 2,
            vectors: [
                { atMs: 1000, square: 0, vector: quantize(Float32Array.from([1, 0])) },
                { atMs: 1000, square: 0, vector: quantize(Float32Array.from([0, 1])) },
            ],
            representatives: [],
        })
    );
};

/** Every file of an added face still on disk. */
const addedFiles = (): string[] =>
    existsSync(dataFile("addedfaces"))
        ? readdirSync(dataFile("addedfaces"), { recursive: true, withFileTypes: true })
              .filter((entry) => entry.isFile())
              .map((entry) => entry.name)
        : [];

beforeEach(() => {
    rmSync(dataFile("addedfaces"), { recursive: true, force: true });
    keepFrame();
    state.ownPerson = "ownPerson";
    state.addedHere = null;
    state.kept = true;
    state.failTag = false;
    state.decisions = [];
    state.matches = [];
    state.calls = [];
    state.self = { vectorIndex: 0, score: 0.6 };
    state.performers = [];
    state.ownTag = null;
    state.confirmed = {};
    state.tags = {};
});

describe("asking", () => {
    it("asks about a video at the moment on screen", () => {
        startFaceSearch({ mediaId: "clip", atMs: 1234 }, admin);

        expect(state.calls).toEqual([["start", "clip", 1234]]);
    });

    it("asks where else a person is from their stored faces, on items the asker can see", () => {
        startElsewhere({ faceIds: ["hidden-a", "m1-a", "m2-a"] }, admin);

        expect(state.calls).toEqual([
            [
                "start",
                "m1",
                0,
                [
                    { mediaId: "m1", vectorIndex: 0 },
                    { mediaId: "m2", vectorIndex: 0 },
                ],
            ],
        ]);
        expect(() => startElsewhere({ faceIds: ["hidden-a"] }, admin)).toThrow(/any more/);
    });

    it("asks about a photograph whole, whatever moment is sent", () => {
        startFaceSearch({ mediaId: "photo1", atMs: 1234 }, admin);

        expect(state.calls).toEqual([["start", "photo1", 0]]);
    });
});

describe("naming the face on the frame", () => {
    it("tags the video asked from and those said to be them as one batch, as one decision", () => {
        const result = nameFromSearch(
            "s1",
            0,
            {
                performer: { by: "id", tagId: "jane" },
                people: [person("m1", "is"), person("m2", "isNot")],
            },
            admin
        );

        expect(state.decisions).toEqual([
            expect.objectContaining({ verdict: "is", tagId: "jane", surface: "search" }),
        ]);
        expect(state.calls.filter((call) => call[0] === "tag")).toEqual([
            [
                "tag",
                [
                    { mediaId: "src", tagId: "jane" },
                    { mediaId: "m1", tagId: "jane" },
                ],
                "Jane on 2 items, from Who is this?",
            ],
        ]);
        expect(result).toMatchObject({ tagId: "jane", name: "Jane", tagged: 2, refused: 1 });
    });

    it("confirms the person on the frame in the video asked from, and those said to be them", () => {
        nameFromSearch(
            "s1",
            0,
            { performer: { by: "id", tagId: "jane" }, people: [person("m1", "is")] },
            admin
        );

        expect(state.calls.filter((call) => call[0] === "confirm")).toEqual([
            ["confirm", ["own", "own2"], "own", "jane", "u1"],
            ["confirm", ["m1-a", "m1-b"], "m1-a", "jane", "u1"],
        ]);
    });

    it("refuses those said not to be them for the performer, and does not tag their items", () => {
        nameFromSearch(
            "s1",
            0,
            { performer: { by: "id", tagId: "jane" }, people: [person("m2", "isNot")] },
            admin
        );

        expect(state.calls.filter((call) => call[0] === "refuse")).toEqual([
            ["refuse", ["m2-a", "m2-b"], "m2-a", "jane", "u1"],
        ]);
        expect(state.calls.find((call) => call[0] === "tag")?.[1]).toEqual([
            { mediaId: "src", tagId: "jane" },
        ]);
    });

    const jane = { performer: { by: "id" as const, tagId: "jane" }, people: [] };
    const did = (what: string) => state.calls.filter((call) => call[0] === what);
    const addedId = (): string => (did("add")[0]![1] as { id: string }).id;

    it("adds a face the video does not have, with its frame and its own vector, and names it", () => {
        state.self = null;

        nameFromSearch("s1", 0, jane, admin);

        expect(did("add")[0]![1]).toMatchObject({
            mediaId: "src",
            atMs: 1000,
            x: 0.1,
            eyes: 40,
            width: 1600,
        });
        expect(did("confirm")).toEqual([["confirm", [addedId()], addedId(), "jane", "u1"]]);
        expect(did("tag")[0]![1]).toEqual([{ mediaId: "src", tagId: "jane" }]);

        const file = decodeVectorFile(
            new Uint8Array(readFileSync(dataFile(addedFaceRelPath(addedId(), "vec"))))
        );

        // The second face's vector, which is where the search said this face's is.
        expect(file.vectors).toHaveLength(1);
        expect(file.vectors[0]!.vector.values[1]).toBeGreaterThan(0);
        expect(readFileSync(dataFile(addedFaceRelPath(addedId(), "webp")), "utf8")).toBe("frame");
    });

    it("adds a face seen only once there, confirming the one that was stored as well", () => {
        state.ownPerson = null;

        nameFromSearch("s1", 0, jane, admin);

        expect(did("confirm").map((call) => call[1])).toEqual([[addedId()], ["own"]]);
    });

    it("adds one said not to be whom it was taken for, and refuses that person for them", () => {
        state.ownTag = "ann";

        nameFromSearch("s1", 0, { ...jane, notSame: true }, admin);

        expect(did("confirm").map((call) => call[1])).toEqual([[addedId()]]);
        expect(did("refuse")).toEqual([["refuse", ["own", "own2"], "own", "jane", "u1"]]);
    });

    it("adds a face once: named again from the same frame, it is the one there", () => {
        state.self = null;
        state.addedHere = { id: "before", tagId: "jane" };

        nameFromSearch("s1", 0, { ...jane, notSame: true }, admin);

        expect(did("add")).toEqual([]);
        expect(did("confirm").map((call) => call[1])).toEqual([["before"]]);
    });

    it("leaves no files behind when the save fails, or the frame was not kept", () => {
        state.self = null;
        state.failTag = true;
        expect(() => nameFromSearch("s1", 0, jane, admin)).toThrow(/disk full/);
        expect(addedFiles()).toEqual([]);

        state.failTag = false;
        rmSync(dataFile(faceFrameRelPath("s1", "webp")));
        expect(() => nameFromSearch("s1", 0, jane, admin)).toThrow(/again/);
        expect(addedFiles()).toEqual([]);

        state.kept = false;
        expect(() => nameFromSearch("s1", 0, jane, admin)).toThrow(/again/);
        expect(did("tag")).toEqual([]);
    });

    it("makes no mystery of somebody named there already", () => {
        state.ownTag = "jane";

        expect(() =>
            nameFromSearch("s1", 0, { performer: { by: "unnamed" }, people: [] }, admin)
        ).toThrow(/already/);
    });

    it("says what the video has each face as", () => {
        state.ownTag = "jane";
        expect(faceSearch("s1", admin).faces[0]!.standing).toMatchObject({
            state: "known",
            performer: { tagId: "jane", name: "Jane" },
            added: false,
        });

        state.self = null;
        expect(faceSearch("s1", admin).faces[0]!.standing).toEqual({ state: "new" });

        state.addedHere = { id: "before", tagId: null };
        expect(faceSearch("s1", admin).faces[0]!.standing).toMatchObject({
            state: "known",
            performer: null,
            added: true,
        });
    });

    it("leaves out candidates the asker cannot see, and the video asked from said again", () => {
        nameFromSearch(
            "s1",
            0,
            {
                performer: { by: "id", tagId: "jane" },
                people: [person("hidden", "is"), person("src", "isNot")],
            },
            admin
        );

        expect(state.calls.filter((call) => call[0] === "refuse")).toEqual([]);
        expect(state.calls.find((call) => call[0] === "tag")?.[1]).toEqual([
            { mediaId: "src", tagId: "jane" },
        ]);
    });

    it("coins a performer from a name typed, and refuses a name with nothing in it", () => {
        nameFromSearch("s1", 0, { performer: { by: "name", name: "Jane Doe" }, people: [] }, admin);

        expect(state.calls).toContainEqual(["named", "coined"]);
        // A new name is owed a rematch, or their Find untagged stays empty until the next one.
        expect(state.calls).toContainEqual(["vocabulary", "performer"]);
        expect(() =>
            nameFromSearch("s1", 0, { performer: { by: "name", name: "!!" }, people: [] }, admin)
        ).toThrow(/letter or digit/);
    });

    it("tags somebody nobody can name, with no rematch: nothing matches a label", () => {
        nameFromSearch("s1", 0, { performer: { by: "unnamed" }, people: [] }, admin);

        expect(state.calls).toContainEqual(["named", "coined"]);
        expect(state.calls).not.toContainEqual(["vocabulary", "performer"]);
    });

    it("offers who the face most likely is: confirmed in the video first, then by reference", () => {
        state.performers = [
            { tagId: "ann", score: 0.6 },
            { tagId: "jane", score: 0.5 },
            { tagId: "gone", score: 0.4 },
        ];
        state.ownTag = "jane";

        expect(faceSearchMatches("s1", 0, admin).likely).toEqual([
            { tagId: "jane", name: "Jane", score: 0.5, here: "confirmed" },
            { tagId: "ann", name: "Ann", score: 0.6, here: null },
        ]);
    });

    it("offers a performer without a reference by the faces on the cards", () => {
        state.performers = [{ tagId: "coined", score: 0.45 }];
        state.matches = [
            { mediaId: "a", vectorIndex: 0, score: 0.7 },
            { mediaId: "b", vectorIndex: 0, score: 0.6 },
        ];
        state.tags = { a: ["jane"], b: ["jane", "ann"] };
        state.confirmed = { b: "ann" };

        expect(
            faceSearchMatches("s1", 0, admin).likely.map(({ tagId, score }) => [tagId, score])
        ).toEqual([
            ["jane", 0.7],
            ["ann", 0.6],
            ["coined", 0.45],
        ]);
    });

    it("puts one of several on an item after those a face is certainly of, and drops the faint", () => {
        state.matches = [
            { mediaId: "a", vectorIndex: 0, score: 0.7 },
            { mediaId: "b", vectorIndex: 0, score: 0.5 },
            { mediaId: "c", vectorIndex: 0, score: 0.1 },
        ];
        state.tags = { a: ["jane", "ann"], c: ["coined"] };
        state.confirmed = { b: "ann" };

        expect(faceSearchMatches("s1", 0, admin).likely).toEqual([
            { tagId: "ann", name: "Ann", score: 0.5, here: null },
            { tagId: "jane", name: "Jane", score: 0.7, here: null },
        ]);
    });

    it("offers five names at most, the most alike", () => {
        const ids = Array.from({ length: 12 }, (_, n) => `p${n}`);

        for (const id of ids) NAMES[id] = id;
        state.matches = ids.map((id, n) => ({ mediaId: id, vectorIndex: 0, score: 0.6 - n / 100 }));
        state.confirmed = Object.fromEntries(ids.map((id) => [id, id]));

        expect(faceSearchMatches("s1", 0, admin).likely.map((tag) => tag.tagId)).toEqual(
            ids.slice(0, 5)
        );

        for (const id of ids) delete NAMES[id];
    });

    it("names each match's performers, for its card to offer", () => {
        state.matches = [{ mediaId: "a", vectorIndex: 0, score: 0.1 }];
        state.tags = { a: ["jane", "ann"] };

        expect(faceSearchMatches("s1", 0, admin).matches[0]!.performers).toEqual([
            { tagId: "jane", name: "Jane" },
            { tagId: "ann", name: "Ann" },
        ]);
    });

    it("offers the performers tagged on the item asked from, its confirmed person first", () => {
        state.tags = { src: ["ann", "jane"] };
        state.ownTag = "jane";

        expect(faceSearchMatches("s1", 0, admin).likely).toEqual([
            { tagId: "jane", name: "Jane", score: null, here: "confirmed" },
            { tagId: "ann", name: "Ann", score: null, here: "tagged" },
        ]);
    });

    it("shows the matches the asker can see, best first, with their titles", () => {
        state.matches = [
            { mediaId: "low", vectorIndex: 0, score: 0.4 },
            { mediaId: "hidden", vectorIndex: 0, score: 0.9 },
            { mediaId: "high", vectorIndex: 1, score: 0.7 },
        ];

        expect(
            faceSearchMatches("s1", 0, admin).matches.map(({ title, score }) => [title, score])
        ).toEqual([
            ["high", 0.7],
            ["low", 0.4],
        ]);
    });

    it("says a face that is not on the frame is not found", () => {
        expect(() => faceSearchMatches("s1", 3, admin)).toThrow(/not on the frame/);
        expect(() => faceSearchMatches("gone", 0, admin)).toThrow(/has gone/);
    });

    it("is for administrators only", () => {
        expect(() =>
            nameFromSearch(
                "s1",
                0,
                { performer: { by: "id", tagId: "jane" }, people: [] },
                { ...admin, scopes: [] }
            )
        ).toThrow(/administrator/);
    });
});

describe("a search from an uploaded picture (§14k)", () => {
    const viewer: AuthContext = { ...admin, userId: "viewer", scopes: [] };

    it("is its uploader's to read, whether or not they are an administrator", () => {
        state.matches = [{ mediaId: "a", vectorIndex: 0, score: 0.5 }];

        expect(faceSearchMatches("upload", 0, viewer).matches.map(({ title }) => title)).toEqual([
            "a",
        ]);
    });

    it("is nobody else's, administrators included", () => {
        expect(() => faceSearchMatches("upload", 0, admin)).toThrow(/has gone/);
        expect(() => faceSearchMatches("upload", 0, { ...viewer, userId: "other" })).toThrow(
            /has gone/
        );
    });

    it("leaves a search from a frame to administrators", () => {
        expect(() => faceSearchMatches("s1", 0, viewer)).toThrow(/administrator/);
    });

    it("names nobody", () => {
        expect(() =>
            nameFromSearch(
                "upload",
                0,
                { performer: { by: "id", tagId: "jane" }, people: [] },
                { ...admin, userId: "viewer" }
            )
        ).toThrow(/does not name/);
    });
});
