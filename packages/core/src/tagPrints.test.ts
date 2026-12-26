import { describe, expect, it } from "vitest";

import { seeded } from "./tagPicture.js";
import {
    arrangePrints,
    drawLeaning,
    drawPrints,
    minglePrints,
    type PrintPick,
} from "./tagPrints.js";

const still = (mediaId: string): PrintPick => ({ mediaId, source: "still" });
const many = (prefix: string, count: number): string[] =>
    Array.from({ length: count }, (_, i) => `${prefix}${i}`);

/** How many of the three were picks, on average over many draws. */
const averagePicks = (picks: PrintPick[]): number => {
    const random = seeded(7);
    let total = 0;

    for (let i = 0; i < 4_000; i += 1) {
        total += drawPrints(picks, many("o", 50), random).filter((print) => print.pick).length;
    }

    return total / 4_000;
};

describe("drawPrints", () => {
    it("shows a lone pick on some days, and leans to the picks as there are more", () => {
        expect(averagePicks(many("s", 1).map(still))).toBeCloseTo(0.56, 1);
        expect(averagePicks(many("s", 3).map(still))).toBeCloseTo(1.14, 1);
        expect(averagePicks(many("s", 10).map(still))).toBeCloseTo(1.65, 1);
    });

    it("always leaves one print to something nobody picked, while there is any", () => {
        const random = seeded(3);

        for (let i = 0; i < 200; i += 1) {
            const prints = drawPrints(many("s", 40).map(still), ["o1"], random);

            expect(prints.filter((print) => print.pick === null)).toHaveLength(1);
        }
    });

    it("fills all three from whichever side has them, no item twice", () => {
        const random = seeded(1);

        for (let i = 0; i < 100; i += 1) {
            for (const prints of [
                drawPrints(many("s", 5).map(still), [], random),
                drawPrints([], many("o", 5), random),
                drawPrints([still("a"), still("a")], ["a", "b", "c"], random),
            ]) {
                expect(new Set(prints.map((print) => print.mediaId)).size).toBe(3);
            }
        }
    });

    it("draws stills over loved items, counting a video once however many stills it has", () => {
        const random = seeded(5);
        const picks: PrintPick[] = [still("a"), { mediaId: "b", source: "loved" }];
        const crowd = Array.from({ length: 20 }, () => still("c"));
        const firsts: Record<string, number> = { a: 0, b: 0, c: 0 };

        for (let i = 0; i < 4_000; i += 1) {
            firsts[drawPrints([...picks, ...crowd], [], random)[0]!.mediaId]! += 1;
        }

        expect(firsts.a! / firsts.b!).toBeCloseTo(3, 0);
        expect(firsts.c! / firsts.a!).toBeCloseTo(1, 0);
    });
});

describe("drawLeaning", () => {
    it("draws by weight, and always leaves one to the rest", () => {
        const random = seeded(4);
        const weights = new Map([
            ["honored", 3],
            ["picked", 1],
        ]);
        const firsts: Record<string, number> = { honored: 0, picked: 0, o1: 0 };

        for (let i = 0; i < 4_000; i += 1) {
            const drawn = drawLeaning(weights, ["honored", "o1"], random);

            expect([...drawn].sort()).toEqual(["honored", "o1", "picked"]);
            firsts[drawn[0]!]! += 1;
        }

        expect(firsts.honored! / firsts.picked!).toBeCloseTo(3, 0);
    });
});

describe("laying prints out", () => {
    it("puts the first in the middle", () => {
        expect(arrangePrints(["m", "x", "y"], false)).toEqual(["x", "m", "y"]);
        expect(arrangePrints(["m", "x", "y"], true)).toEqual(["y", "m", "x"]);
        expect(arrangePrints(["m"], true)).toEqual(["m"]);
        expect(arrangePrints([], false)).toEqual([]);
    });

    it("mingles two lists, each in its order and nothing twice", () => {
        const mingled = minglePrints(["a", "b"], ["b", "c", "d"], 0.5, seeded(2));

        expect([...mingled].sort()).toEqual(["a", "b", "c", "d"]);
        expect(minglePrints(["a", "b"], ["c"], 1, seeded(2))).toEqual(["a", "b", "c"]);
        expect(minglePrints(["a"], ["c"], 0, seeded(2))).toEqual(["c", "a"]);
    });
});
