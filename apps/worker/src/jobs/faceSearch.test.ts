import { describe, expect, it, vi } from "vitest";

import { normaliseVector, quantize, type Quantized } from "@private-stock/core";

/**
 * Where else a person is seen (§5f "Elsewhere"): searched from their stored faces, in memory, with
 * their own items left out. The frame search is the integration test's, since it reads a file.
 */

/** A face pointing mostly along `axis`, a little along the next: alike faces share an axis. */
const along = (axis: number, lean = 0.2): Quantized => {
    const vector = new Float32Array(512);

    vector[axis] = 1;
    vector[axis + 1] = lean;

    return quantize(normaliseVector(vector));
};

const library = new Map<string, (Quantized | null)[] | null>([
    ["theirs-1", [along(0)]],
    ["theirs-2", [along(0, 0.3)]],
    ["same-elsewhere", [along(100), along(0, 0.25)]],
    ["somebody-else", [along(200)]],
    ["unread", null],
]);

const anchor = (tagId: string, lean: number) => {
    const centre = new Float32Array(512);

    centre[0] = 1;
    centre[1] = lean;

    return [tagId, { tagId, centre: normaliseVector(centre) }] as const;
};

/** Six of one room all nearer than the other room's only performer. */
const rooms = new Map([
    ["cellar", new Map([1, 2, 3, 4, 5, 6].map((n) => anchor(`cellar-${n}`, n / 10)))],
    ["family", new Map([anchor("family-1", 5)])],
]);

vi.mock("./faceAnchors.js", () => ({
    libraryFaces: async () => ({ faces: library, rooms }),
}));

vi.mock("@private-stock/db", () => ({ faceSearchRepo: {}, mediaRepo: {} }));

const { searchFromFaces } = await import("./faceSearch.js");

describe("where else a person is seen", () => {
    it("finds the items whose faces are most like theirs, leaving their own out", async () => {
        const [person] = await searchFromFaces([
            { mediaId: "theirs-1", vectorIndex: 0 },
            { mediaId: "theirs-2", vectorIndex: 0 },
        ]);

        expect(person.self).toBeNull();
        expect(person.matches[0]).toMatchObject({ mediaId: "same-elsewhere", vectorIndex: 1 });
        expect(person.matches.map((match) => match.mediaId)).not.toContain("theirs-1");
        expect(person.matches.map((match) => match.mediaId)).not.toContain("theirs-2");
    });

    it("keeps each room's nearest performers, so one room's cannot crowd out the other's", async () => {
        const [person] = await searchFromFaces([{ mediaId: "theirs-1", vectorIndex: 0 }]);
        const tagIds = person.performers?.map((match) => match.tagId);

        expect(tagIds).toHaveLength(6);
        expect(tagIds?.at(-1)).toBe("family-1");
    });

    it("says when their faces have been read again since", async () => {
        await expect(searchFromFaces([{ mediaId: "unread", vectorIndex: 0 }])).rejects.toThrow(
            /read again/
        );
    });
});
