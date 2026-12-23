import { describe, expect, it, vi } from "vitest";

import { POUR_POOL, POUR_SIZE, type PourReason } from "@private-stock/core";

vi.mock("@private-stock/db", () => ({}));

const { compose, dealtBefore, drawLenses, eveningIn, pourSeed, shuffle, singleFlight } =
    await import("./pourService");

const ids = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, i) => `${prefix}${i}`);

describe("the pour (§14j)", () => {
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

    it("orders the sections by the pour's draw", () => {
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

    it("leaves out what this evening has poured, and makes up the shortfall", () => {
        const before = dealtBefore([
            { mediaId: "k0", reason: "look", likeId: "liked", seenAt: null },
            { mediaId: "n0", reason: "neverOpened", seenAt: null },
            { mediaId: "p0", reason: "performer", tagId: "t", seenAt: null },
        ]);
        const never = ids("n", 40);
        const poured = compose(
            lenses({ look: ids("k", 3), performer: ["p0"], never }),
            [{ reason: "neverOpened", ids: never }],
            () => 0.5,
            before.mediaIds
        ).map((entry) => entry.mediaId);

        expect(poured).toHaveLength(POUR_SIZE);
        expect(poured.filter((id) => before.mediaIds.has(id))).toEqual([]);
        expect([...before.likeIds, ...before.tagIds]).toEqual(["liked", "t"]);
    });

    it("makes a section of its own for a spare whose lens was not drawn", () => {
        const chance = ids("c", 40);
        const poured = compose(
            [
                { reason: "drift" as const, ids: ids("d", 6), likeId: "liked" },
                { reason: "pairing" as const, ids: ids("p", 6), tagId: "a", pairTagId: "b" },
            ],
            [
                { reason: "neverOpened", ids: [] },
                { reason: "chance", ids: chance },
            ],
            () => 0.5
        );

        expect(poured).toHaveLength(POUR_SIZE);
        expect(poured.filter((entry) => entry.reason === "chance")).toHaveLength(18);
        expect(poured.find((entry) => entry.reason === "pairing")).toEqual({
            mediaId: "p0",
            reason: "pairing",
            tagId: "a",
            pairTagId: "b",
        });
    });

    it("counts a pairing's both performers and a stranger as poured this evening", () => {
        const before = dealtBefore([
            { mediaId: "x", reason: "pairing", tagId: "a", pairTagId: "b", seenAt: null },
            { mediaId: "y", reason: "stranger", newPersonId: "s", seenAt: null },
        ]);

        expect([...before.tagIds]).toEqual(["a", "b"]);
        expect([...before.newPersonIds]).toEqual(["s"]);
    });

    it("shuffles the same way from the same draw, and keeps every item", () => {
        const draw = () => {
            let state = 0.37;

            return () => (state = (state * 9301 + 0.49297) % 1);
        };
        const items = ids("i", 20);

        expect(shuffle(items, draw())).toEqual(shuffle(items, draw()));
        expect(shuffle(items, draw()).sort()).toEqual([...items].sort());
    });

    it("draws differently for each pour", () => {
        expect(pourSeed("a")).not.toBe(pourSeed("b"));
    });

    it("keeps the household's evening, which runs past midnight", () => {
        const at = new Date("2026-12-11T07:00:00Z");

        expect(eveningIn("UTC", at)).toBe("2026-12-11");
        // Two in the morning in New York: still the tenth's evening. Five is the next.
        expect(eveningIn("America/New_York", at)).toBe("2026-12-10");
        expect(eveningIn("America/New_York", new Date("2026-12-11T10:00:00Z"))).toBe("2026-12-11");
    });
});

describe("drawing the lenses", () => {
    const people: PourReason[] = ["performer", "pairing", "stranger"];
    const offer = async (reason: PourReason) => ({ reason, ids: [`${reason}0`] });
    const drawn = async (...args: Parameters<typeof drawLenses>) =>
        (await drawLenses(...args)).map((bucket) => bucket.reason);

    it("draws five, one of them at most about particular people", async () => {
        expect(await drawn([...people, ...POUR_POOL], offer, new Set())).toEqual([
            "performer",
            "look",
            "drift",
            "neverOpened",
            "lovedNotLately",
        ]);
    });

    it("tries the next lens about people when one is empty, used up or fails", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const deal = async (reason: PourReason) => {
            if (reason === "performer") throw new Error("unreadable");

            return offer(reason);
        };

        expect(await drawn([...people, "chance"], deal, new Set(["pairing0"]))).toEqual([
            "stranger",
            "chance",
        ]);
        expect(warn).toHaveBeenCalledTimes(1);
        warn.mockRestore();
    });
});

describe("one pour dealt at a time", () => {
    it("answers a second ask while one is running with the same deal", async () => {
        const flights = new Map<string, Promise<string>>();
        let release = (_id: string) => {};
        const run = vi.fn(() => new Promise<string>((resolve) => (release = resolve)));

        const first = singleFlight(flights, "me:cellar", run);
        const second = singleFlight(flights, "me:cellar", run);

        expect(run).toHaveBeenCalledTimes(1);
        expect(flights.has("me:cellar")).toBe(true);

        release("pour-1");

        expect(await first).toBe("pour-1");
        expect(await second).toBe("pour-1");
        expect(flights.has("me:cellar")).toBe(false);
    });

    it("deals for another viewer or room apart, and again once the last has landed", async () => {
        const flights = new Map<string, Promise<string>>();
        const run = vi.fn(async () => "pour");

        await Promise.all([
            singleFlight(flights, "me:cellar", run),
            singleFlight(flights, "me:games", run),
        ]);
        await singleFlight(flights, "me:cellar", run);

        expect(run).toHaveBeenCalledTimes(3);
    });

    it("frees the room when a deal fails", async () => {
        const flights = new Map<string, Promise<string>>();

        await expect(
            singleFlight(flights, "me:cellar", async () => {
                throw new Error("nothing left");
            })
        ).rejects.toThrow("nothing left");
        expect(flights.size).toBe(0);
    });
});
