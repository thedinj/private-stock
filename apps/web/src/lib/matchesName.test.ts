import { describe, expect, it } from "vitest";

import { matchesName } from "./matchesName";

describe("matchesName", () => {
    it("matches the start of any word, in any order and case", () => {
        expect(matchesName("Performers", "pe")).toBe(true);
        expect(matchesName("Best of the summer", "SUM best")).toBe(true);
        expect(matchesName("All views & playlists", "playl")).toBe(true);
    });

    it("does not match inside a word", () => {
        expect(matchesName("Reopened", "pe")).toBe(false);
    });

    it("needs every word typed, and something typed", () => {
        expect(matchesName("Best of the summer", "best winter")).toBe(false);
        expect(matchesName("Library", "  ")).toBe(false);
        expect(matchesName("Library", "&")).toBe(false);
    });
});
