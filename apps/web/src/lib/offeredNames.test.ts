import { describe, expect, it } from "vitest";

import { NAMES_OFFERED, offeredNames, type OfferedName } from "./offeredNames";

const guess = (tagId: string, here: OfferedName["here"] = null): OfferedName => ({
    tagId,
    name: tagId,
    score: 0.6,
    here,
});
const card = (score: number, ...ids: string[]) => ({
    score,
    performers: ids.map((tagId) => ({ tagId, name: tagId })),
});
const ids = (names: OfferedName[]) => names.map((tag) => tag.tagId);

describe("the names Who is this? offers", () => {
    it("is the search's guesses until something is ticked", () => {
        expect(ids(offeredNames([guess("a"), guess("b")], []))).toEqual(["a", "b"]);
    });

    it("puts the ticked cards' names after whom the face is confirmed as, each name once", () => {
        const likely = [guess("sure", "confirmed"), guess("a"), guess("b")];

        expect(ids(offeredNames(likely, [card(0.2, "new"), card(0.1, "b")]))).toEqual([
            "sure",
            "new",
            "b",
            "a",
        ]);
    });

    it("leads with the name on most of the ticked cards", () => {
        expect(ids(offeredNames([], [card(0.7, "x", "y"), card(0.5, "y")]))).toEqual(["y", "x"]);
    });

    it("stops at five", () => {
        const crowd = Array.from({ length: 12 }, (_, n) => `p${n}`);

        expect(offeredNames([guess("a")], [card(0.5, ...crowd)])).toHaveLength(NAMES_OFFERED);
    });
});
