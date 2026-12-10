import { describe, expect, it, vi } from "vitest";

import { POUR_SIZE } from "@private-stock/core";

vi.mock("@private-stock/db", () => ({}));

const { compose, pourSeed, todayIn } = await import("./pourService");

const ids = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, i) => `${prefix}${i}`);

describe("the daily pour (§14j)", () => {
    const lenses = (over: Partial<Record<string, string[]>> = {}) => [
        { reason: "look" as const, ids: over.look ?? [], likeId: "liked" },
        {
            reason: "performer" as const,
            ids: over.performer ?? [],
            tagIds: (over.performer ?? []).map(() => "t"),
        },
        { reason: "neverOpened" as const, ids: over.never ?? [] },
        { reason: "lovedNotLately" as const, ids: over.loved ?? [] },
        { reason: "chance" as const, ids: over.chance ?? [] },
    ];

    it("pours six of each lens, a lens at a time", () => {
        const poured = compose(
            lenses({
                look: ids("k", 12),
                performer: ids("p", 12),
                never: ids("n", 30),
                loved: ids("l", 6),
                chance: ids("c", 36),
            }),
            [],
            () => 0.5
        );

        expect(poured).toHaveLength(POUR_SIZE);

        // Each lens is one unbroken run of six.
        const runs = poured.map((entry) => entry.reason).filter((r, i, all) => r !== all[i - 1]);

        expect(runs).toHaveLength(5);
        expect(poured.filter((entry) => entry.reason === "look")).toEqual(
            ids("k", 6).map((mediaId) => ({ mediaId, reason: "look", likeId: "liked" }))
        );
        expect(poured.find((entry) => entry.reason === "performer")?.tagId).toBe("t");
    });

    it("keeps the look's run whole when another lens offers the same item", () => {
        const poured = compose(
            lenses({ look: ["a", "b"], never: ["b", "c"], chance: ["a", "d"] }),
            []
        );

        expect(poured.find((entry) => entry.mediaId === "b")?.reason).toBe("look");
        expect(poured.map((entry) => entry.mediaId).sort()).toEqual(["a", "b", "c", "d"]);
    });

    it("makes up a short lens from never opened, then at random, and says which", () => {
        const never = ids("n", 9);
        const chance = ids("c", 40);
        const poured = compose(lenses({ never, chance }), [
            { reason: "neverOpened", ids: never },
            { reason: "chance", ids: chance },
        ]);

        expect(poured).toHaveLength(POUR_SIZE);
        expect(poured.filter((entry) => entry.reason === "neverOpened")).toHaveLength(9);
        expect(poured.filter((entry) => entry.reason === "chance")).toHaveLength(21);
    });

    it("orders the sections by the day's draw", () => {
        const sections = (draws: number[]) => {
            let i = 0;

            return compose(
                lenses({ look: ["k"], never: ["n"], chance: ["c"] }),
                [],
                () => draws[i++]
            ).map((entry) => entry.mediaId);
        };

        expect(sections([0.1, 0.2, 0.3])).toEqual(["k", "n", "c"]);
        expect(sections([0.9, 0.2, 0.3])).toEqual(["n", "c", "k"]);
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
