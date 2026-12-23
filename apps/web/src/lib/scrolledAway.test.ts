import { describe, expect, it } from "vitest";

import { nextScrolledAway } from "./scrolledAway";

const at = (y: number, away = false) => ({ y, away });

describe("nextScrolledAway", () => {
    it("goes on the way down and comes back on the way up", () => {
        expect(nextScrolledAway(at(200), 240)).toEqual(at(240, true));
        expect(nextScrolledAway(at(900, true), 880)).toEqual(at(880, false));
    });

    it("is always there near the top", () => {
        expect(nextScrolledAway(at(40), 110)).toEqual(at(110, false));
        expect(nextScrolledAway(at(200, true), 90)).toEqual(at(90, false));
    });

    it("adds up small moves rather than losing them", () => {
        expect(nextScrolledAway(at(300), 304)).toEqual(at(300));
        expect(nextScrolledAway(at(300), 308)).toEqual(at(308, true));
    });

    it("ignores a page put back where it was", () => {
        expect(nextScrolledAway(at(0), 4000)).toEqual(at(4000, false));
    });
});
