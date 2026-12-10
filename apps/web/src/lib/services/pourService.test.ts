import { describe, expect, it, vi } from "vitest";

import { POUR_SIZE } from "@private-stock/core";

vi.mock("@private-stock/db", () => ({}));

const { compose, interleave, pourSeed, todayIn } = await import("./pourService");

const ids = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, i) => `${prefix}${i}`);

describe("the daily pour (§14j)", () => {
    it("pours each reason up to its share and tops up from never opened", () => {
        const never = ids("n", 40);
        const poured = compose(
            [
                { reason: "neverOpened", ids: never },
                { reason: "lovedNotLately", ids: ids("l", 3) },
                { reason: "performer", ids: ["p0", "p1"], tagIds: ["t", "t"] },
                { reason: "started", ids: [] },
                { reason: "chance", ids: ["c0", "c1", "c2"] },
            ],
            [{ reason: "neverOpened", ids: never }]
        );

        expect(poured).toHaveLength(POUR_SIZE);
        expect(poured.filter((entry) => entry.reason === "lovedNotLately")).toHaveLength(3);
        expect(poured.filter((entry) => entry.reason === "chance")).toHaveLength(2);
        expect(poured.filter((entry) => entry.reason === "performer")).toEqual([
            { mediaId: "p0", reason: "performer", tagId: "t" },
            { mediaId: "p1", reason: "performer", tagId: "t" },
        ]);
        // Twelve of its own and thirteen more to make up the shortfall.
        expect(poured.filter((entry) => entry.reason === "neverOpened")).toHaveLength(23);
    });

    it("pours an item once, under the first reason that offered it", () => {
        const poured = compose(
            [
                { reason: "neverOpened", ids: ["a", "b"] },
                { reason: "lovedNotLately", ids: ["b", "c"] },
                { reason: "performer", ids: [] },
                { reason: "started", ids: [] },
                { reason: "chance", ids: ["a", "d"] },
            ],
            [{ reason: "chance", ids: [] }]
        );

        expect(poured.map((entry) => entry.mediaId).sort()).toEqual(["a", "b", "c", "d"]);
        expect(poured.find((entry) => entry.mediaId === "b")?.reason).toBe("neverOpened");
    });

    it("tops up a short library at random, and says so", () => {
        const poured = compose(
            [
                { reason: "neverOpened", ids: ["n0", "n1"] },
                { reason: "lovedNotLately", ids: [] },
                { reason: "performer", ids: [] },
                { reason: "started", ids: [] },
                { reason: "chance", ids: ids("c", 40) },
            ],
            [
                { reason: "neverOpened", ids: ["n0", "n1"] },
                { reason: "chance", ids: ids("c", 40) },
            ]
        );

        expect(poured).toHaveLength(POUR_SIZE);
        expect(poured.filter((entry) => entry.reason === "neverOpened")).toHaveLength(2);
        expect(poured.filter((entry) => entry.reason === "chance")).toHaveLength(28);
    });

    it("spreads the reasons through the evening rather than in blocks", () => {
        const order = interleave([
            { entries: ids("n", 4).map((mediaId) => ({ mediaId, reason: "neverOpened" })) },
            { entries: [{ mediaId: "c", reason: "chance" }] },
        ]).map((entry) => entry.mediaId);

        expect(order).toEqual(["n0", "n1", "c", "n2", "n3"]);
    });

    it("deals the same for a day, and anew the next", () => {
        expect(pourSeed("u", "cellar", "2026-12-10")).toBe(pourSeed("u", "cellar", "2026-12-10"));
        expect(pourSeed("u", "cellar", "2026-12-10")).not.toBe(
            pourSeed("u", "cellar", "2026-12-11")
        );
        expect(pourSeed("u", "cellar", "2026-12-10")).not.toBe(
            pourSeed("u", "family", "2026-12-10")
        );
    });

    it("keeps the household's day, not the server's", () => {
        const late = new Date("2026-12-11T03:00:00Z");

        expect(todayIn("UTC", late)).toBe("2026-12-11");
        expect(todayIn("America/New_York", late)).toBe("2026-12-10");
    });
});
