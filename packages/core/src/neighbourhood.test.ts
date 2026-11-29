import { describe, expect, it } from "vitest";

import {
    KEYWORD_WEIGHT,
    LOOK_FLOOR,
    NEIGHBOURHOOD_WEIGHTS,
    PERFORMER_WEIGHT,
    lookTerm,
    pickNeighbours,
    scoreNeighbour,
    type NeighbourCandidate,
} from "./neighbourhood.js";

const candidate = (
    mediaId: string,
    lookPercentile: number,
    shared: Partial<Pick<NeighbourCandidate, "performer" | "source" | "keyword">> = {}
): NeighbourCandidate => ({
    mediaId,
    lookPercentile,
    performer: 0,
    source: 0,
    keyword: 0,
    ...shared,
});

describe("lookTerm", () => {
    it("counts only the best tenth, rising to 1 at the best match", () => {
        expect(lookTerm(LOOK_FLOOR - 0.1)).toBe(0);
        expect(lookTerm(LOOK_FLOOR)).toBe(0);
        expect(lookTerm(1)).toBe(1);
        expect(lookTerm(0.95)).toBeCloseTo(0.5);
    });
});

describe("scoreNeighbour", () => {
    it("adds what is shared, strongest reason first", () => {
        const scored = scoreNeighbour(
            candidate("b", 1, { performer: 1, keyword: 1 }),
            NEIGHBOURHOOD_WEIGHTS.all
        );

        expect(scored.tagPart).toBeCloseTo(KEYWORD_WEIGHT + PERFORMER_WEIGHT);
        expect(scored.reasons).toEqual(["look", "keyword", "performer"]);
    });

    it("stops counting keywords past the cap", () => {
        const two = scoreNeighbour(candidate("b", 0, { keyword: 2 }), NEIGHBOURHOOD_WEIGHTS.all);
        const five = scoreNeighbour(candidate("b", 0, { keyword: 5 }), NEIGHBOURHOOD_WEIGHTS.all);

        expect(five.score).toBe(two.score);
    });

    it("ignores what the mode does not weigh", () => {
        const scored = scoreNeighbour(
            candidate("b", 1, { keyword: 2 }),
            NEIGHBOURHOOD_WEIGHTS.performer
        );

        expect(scored.lookPart + scored.tagPart).toBe(0);
        expect(scored.reasons).toEqual([]);
    });
});

describe("pickNeighbours", () => {
    it("lets a shared keyword pull a so-so look-alike past a close one", () => {
        const picked = pickNeighbours(
            [candidate("close", 0.99), candidate("tagged", 0.93, { keyword: 1, performer: 1 })],
            "all",
            2
        );

        expect(picked.map((n) => n.mediaId)).toEqual(["tagged", "close"]);
    });

    it("keeps room on the ring for look-alikes", () => {
        const performerItems = Array.from({ length: 10 }, (_, i) =>
            candidate(`p${i}`, 0.5, { performer: 1, keyword: 1 })
        );
        const lookAlikes = Array.from({ length: 10 }, (_, i) =>
            candidate(`l${i}`, 0.995 - i / 1000)
        );
        const picked = pickNeighbours([...performerItems, ...lookAlikes], "all", 7, 4);

        expect(picked.filter((n) => n.mediaId.startsWith("p"))).toHaveLength(4);
        expect(picked).toHaveLength(7);
    });

    it("orders a performer's items by look in the performer mode", () => {
        const picked = pickNeighbours(
            [
                candidate("far", 0.2, { performer: 1 }),
                candidate("near", 0.8, { performer: 1 }),
                candidate("stranger", 1),
            ],
            "performer",
            5
        );

        expect(picked.map((n) => n.mediaId)).toEqual(["near", "far"]);
    });

    it("leaves out what has nothing in common", () => {
        expect(pickNeighbours([candidate("b", 0.5)], "all", 7)).toEqual([]);
    });
});
