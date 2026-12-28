import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
    EMBED_DIMS,
    REPRESENTATIVES_LOG_REL_PATH,
    encodeRepresentatives,
    encodeVectorFile,
    findQuerySchema,
    normaliseVector,
    quantize,
    vectorFileRelPath,
    type MediaQuery,
    type VectorFile,
} from "@private-stock/core";

import type { AuthContext } from "../auth/withAuth";

/**
 * Find and Leap (§5e "Find and leap"): the best matches for a moment, without the item's copies or
 * anywhere the run has been, narrowed by who is in them.
 *
 * Real vectors files and a real log, as `lookService.test.ts` has; the database is stood in for,
 * and answers the person filter from the performers below.
 */

const dataDir = mkdtempSync(path.join(tmpdir(), "ps-find-"));

/** Who each item is tagged with. */
const performers: Record<string, string[]> = {
    asked: ["bea"],
    near: ["cara"],
    copy: ["bea"],
    same: ["bea"],
    untagged: [],
    far: ["cara"],
};
const groups: Record<string, string> = { asked: "g1", copy: "g1", near: "g2", nearCopy: "g2" };
let askedFor: MediaQuery | null = null;

const allowed = (query: MediaQuery, id: string): boolean => {
    const mine = performers[id] ?? [];
    const wantsAnybody = query.groups?.some((group) => group.match === "none") ?? false;

    return (
        (query.tags ?? []).every((tag) => mine.includes(tag)) &&
        !(query.notTags ?? []).some((tag) => mine.includes(tag)) &&
        (!wantsAnybody || mine.length > 0)
    );
};

vi.mock("@private-stock/db", async () => {
    const { readPlanMock } = await import("./readPlanMock");
    const repos = {
        mediaRepo: {
            matchingIds: (query: MediaQuery, _user: string, _roots: string[], ids: string[]) => {
                askedFor = query;

                return ids.filter((id) => allowed(query, id)).map((id) => ({ id, kind: "video" }));
            },
        },
        tagRepo: {
            listForMedia: (id: string) =>
                (performers[id] ?? []).map((tagId) => ({
                    tagId,
                    kind: "performer",
                    name: tagId,
                    private: null,
                })),
        },
        dupeRepo: {
            groupsContaining: (ids: string[]) =>
                [...new Set(ids.flatMap((id) => groups[id] ?? []))].map((id) => ({ id })),
            membersOf: (ids: string[]) =>
                Object.entries(groups)
                    .filter(([, groupId]) => ids.includes(groupId))
                    .map(([mediaId, groupId]) => ({ mediaId, groupId })),
        },
    };

    return { ...repos, ...(await readPlanMock(repos)) };
});

vi.mock("./mediaService", () => ({
    lookupMediaReads: function* (ids: string[]) {
        return ids
            .filter((id) => id !== "hidden")
            .map((id) => ({ id, kind: "video", title: id.toUpperCase(), coverUrl: `/${id}` }));
    },
}));
vi.mock("./spriteThumb", () => ({ spriteTileUrl: () => null }));
vi.mock("@private-stock/core/server", async (original) => ({
    ...(await original<typeof import("@private-stock/core/server")>()),
    loadConfig: () => ({ dataDir }),
}));

const { findMatches } = await import("./findService");

const auth: AuthContext = {
    userId: "u1",
    email: "u1@example.test",
    displayName: "U",
    scopes: [],
    accessibleRootIds: ["r1"],
    domain: null,
    tokenEpoch: 0,
};

/** A unit vector along the first axis, leaning `lean` of the way towards the second. */
const direction = (lean: number): Float32Array => {
    const vector = new Float32Array(EMBED_DIMS);

    vector[0] = 1 - lean;
    vector[1] = lean;

    return normaliseVector(vector);
};

const embed = (mediaId: string, moments: [number, number][]) => {
    const file: VectorFile = {
        model: "clip-b32-vision-uint8",
        stageVersion: 1,
        dims: EMBED_DIMS,
        vectors: moments.map(([atMs, lean]) => ({
            atMs,
            square: 0,
            vector: quantize(direction(lean)),
        })),
        representatives: [0],
    };
    const vecPath = path.join(dataDir, vectorFileRelPath(mediaId));

    mkdirSync(path.dirname(vecPath), { recursive: true });
    writeFileSync(vecPath, encodeVectorFile(file));
    appendFileSync(
        path.join(dataDir, REPRESENTATIVES_LOG_REL_PATH),
        encodeRepresentatives(mediaId, file)
    );
};

mkdirSync(path.join(dataDir, "embed"), { recursive: true });
embed("asked", [[4000, 0]]);
embed("copy", [[4000, 0]]);
embed("near", [
    [1000, 0.2],
    [9000, 0.05],
]);
embed("nearCopy", [[1000, 0.21]]);
embed("same", [[2000, 0.3]]);
embed("untagged", [[3000, 0.4]]);
embed("far", [[5000, 0.9]]);

afterAll(() => rmSync(dataDir, { recursive: true, force: true }));
beforeEach(() => {
    askedFor = null;
});

const find = async (params: Record<string, string> = {}) =>
    findMatches("asked", findQuerySchema.parse({ at: "4100", ...params }), auth);
const ids = (found: Awaited<ReturnType<typeof find>>) => found.matches.map((match) => match.id);

describe("findMatches", () => {
    it("answers best first, at the moment each matched, with copies left out", async () => {
        const found = await find();

        // Neither the item's own copy, nor two copies of one match.
        expect(ids(found)).toEqual(["near", "same", "untagged", "far"]);
        // Its representative is at 1 s; the full read found the closer moment.
        expect(found.matches[0].atMs).toBe(9000);
        expect(found.asked).toMatchObject({ id: "asked", atMs: 4100 });
    });

    it("leaves out where the run has been, and its copies", async () => {
        expect(ids(await find({ skip: "nearCopy", limit: "1" }))).toEqual(["same"]);
    });

    it("keeps to the same performer, or to somebody else who is tagged", async () => {
        expect(ids(await find({ person: "same" }))).toEqual(["same"]);
        // Nobody tagged could be anybody, the same person included.
        expect(ids(await find({ person: "other" }))).toEqual(["near", "far"]);
    });

    it("ignores a performer the item does not carry", async () => {
        const found = await find({ person: "same", performer: "cara" });

        expect(askedFor?.tags).toEqual(["bea"]);
        expect(found.person).toBe("same");
    });

    it("asks for anyone, and says so, when nobody is tagged", async () => {
        const found = await findMatches(
            "untagged",
            findQuerySchema.parse({ at: "3000", person: "same" }),
            auth
        );

        expect(found.person).toBe("any");
        expect(ids(found)).toContain("asked");
    });
});
