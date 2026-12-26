import { beforeEach, describe, expect, it, vi } from "vitest";

import { NotFoundError } from "@private-stock/core";

import type { AuthContext } from "../auth/withAuth";

/**
 * What a tag page's prints show (§6 "A tag's prints"). The draw itself is `tagPrints.test.ts`'s and
 * the queries are `tagPrintRepo.test.ts`'s; this is what the service does between the two.
 */

interface PickRow {
    source: "still" | "clip" | "loved";
    id: string;
    mediaId: string;
    atMs: number | null;
    tagged: 1 | null;
}

const world = {
    tag: { id: "t", kind: "performer", ownerId: null as string | null, domain: "cellar" },
    picks: [] as PickRow[],
    others: [] as string[],
    faces: [] as {
        mediaId: string;
        atMs: number;
        x: number;
        y: number;
        w: number;
        h: number;
        score: number;
    }[],
    performers: new Map<string, number>(),
    /** The item behind the picture beside the name. */
    beside: null as string | null,
    auto: null as { mediaId: string; tileAtMs: number | null } | null,
    posters: [] as { id: string; atMs: number }[],
};

const answers: Record<string, (...args: never[]) => unknown> = {
    findTag: () => world.tag,
    printPicks: () => world.picks,
    printOthers: () => world.others,
    printFacedItems: () => [...new Set(world.faces.map((face) => face.mediaId))],
    printFaces: () => world.faces,
    performerCounts: () => world.performers,
    findTagPicture: () => world.auto ?? undefined,
    tagPictures: () => new Map(world.beside ? [["t", { mediaId: world.beside }]] : []),
    listByIds: (ids: string[]) => ids.map((id) => ({ id })),
    capturesByIds: (ids: string[]) => ids.map((id) => ({ id })),
    artifactsForMedia: () => world.posters,
};

vi.mock("@private-stock/db", () => ({
    read: function* (name: string, ...args: unknown[]) {
        return (yield { name, args }) as unknown;
    },
    runOffThread: async (plan: Generator<{ name: string; args: never[] }, unknown, unknown>) => {
        let step = plan.next();

        while (!step.done) step = plan.next(answers[step.value.name]!(...step.value.args));

        return step.value;
    },
}));
vi.mock("./tagService", () => ({
    visibleTo: (tag: { ownerId: string | null }, auth: AuthContext) =>
        tag.ownerId === null || tag.ownerId === auth.userId,
}));
vi.mock("./frameService", () => ({
    frameUrl: (mediaId: string, poster: { id: string }) => `/art/${mediaId}/${poster.id}`,
    toCapture: (row: { id: string }) => ({
        artifactId: row.id,
        url: `/still/${row.id}`,
        fullUrl: `/full/${row.id}`,
        width: 1920,
        height: 1080,
        atMs: 4_000,
    }),
}));
vi.mock("./mediaService", () => ({
    listPage: function* (rows: { id: string }[]) {
        return rows.map(({ id }) => ({
            id,
            kind: "video",
            title: id,
            coverUrl: `/cover/${id}`,
            width: 1920,
            height: 1080,
            durationMs: 100_000,
        }));
    },
}));
vi.mock("./lookService", () => ({
    momentsLike: async (_: unknown, ids: string[]) => new Map(ids.map((id) => [id, 7_000])),
}));

const { getTagPrints } = await import("./tagPrintService");

const ANNA = { userId: "anna", accessibleRootIds: ["root"] } as unknown as AuthContext;
const still = (id: string, mediaId: string): PickRow => ({
    source: "still",
    id,
    mediaId,
    atMs: 4_000,
    tagged: null,
});
const face = (mediaId: string, atMs: number) => ({
    mediaId,
    atMs,
    x: 0.7,
    y: 0.1,
    w: 0.2,
    h: 0.4,
    score: 0.9,
});
/** Every print over many days. */
const manyDays = async () =>
    (
        await Promise.all(
            Array.from(
                { length: 60 },
                async (_, day) => (await getTagPrints("t", day, ANNA)).prints
            )
        )
    ).flat();

beforeEach(() => {
    Object.assign(world, {
        tag: { id: "t", kind: "performer", ownerId: null, domain: "cellar" },
        picks: [],
        others: ["o1", "o2", "o3", "o4"],
        faces: [],
        performers: new Map(),
        beside: null,
        auto: null,
        posters: [],
    });
});

describe("a tag's prints", () => {
    it("hold still for the day, and are three different items", async () => {
        world.picks = [still("s1", "p1")];

        const { prints } = await getTagPrints("t", 5, ANNA);

        expect(await getTagPrints("t", 5, ANNA)).toEqual({ prints });
        expect(new Set(prints.map((print) => print.mediaId)).size).toBe(3);
    });

    it("pass over a still that may be of somebody else, while there is one that is not", async () => {
        world.picks = [still("theirs", "pair"), still("hers", "vouched")];
        world.performers = new Map([
            ["pair", 2],
            ["vouched", 2],
        ]);
        world.faces = [face("vouched", 6_000)];

        const keys = new Set((await manyDays()).map((print) => print.key));

        expect(keys).toContain("hers");
        expect(keys).not.toContain("theirs");
    });

    it("print an unpicked item at the performer's face, centered on it", async () => {
        world.others = ["o1", "o2", "o3"];
        world.faces = [face("o1", 9_000)];

        const print = (await getTagPrints("t", 1, ANNA)).prints.find(
            (each) => each.mediaId === "o1"
        );

        expect(print).toMatchObject({ frame: "tile", atMs: 9_000, why: "other" });
        expect(print?.focus?.x).toBeCloseTo(0.8);
        expect(print?.focus?.y).toBeCloseTo(0.3);
    });

    it("print a keyword's items at the moment most like its typical frame, if it has one", async () => {
        world.tag = { ...world.tag, kind: "tag" };
        expect((await manyDays()).every((print) => print.frame === "ready")).toBe(true);

        world.auto = { mediaId: "typical", tileAtMs: null };
        expect((await manyDays()).every((print) => print.frame === "ready")).toBe(true);

        world.auto = { mediaId: "typical", tileAtMs: 3_000 };
        expect(
            (await manyDays()).every((print) => print.frame === "tile" && print.atMs === 7_000)
        ).toBe(true);
    });

    it("fill three from one video, well apart, before the item beside the name", async () => {
        world.others = ["o1", "beside"];
        world.beside = "beside";
        world.posters = [
            { id: "a", atMs: 30_000 },
            { id: "b", atMs: 31_000 },
            { id: "c", atMs: 70_000 },
        ];

        const { prints } = await getTagPrints("t", 1, ANNA);

        expect(prints.map((print) => print.key).sort()).toEqual(["a", "c", "o1"]);

        world.posters = [];
        expect((await getTagPrints("t", 1, ANNA)).prints.map((print) => print.key).sort()).toEqual([
            "beside",
            "o1",
        ]);
    });

    it("are nobody else's business for a private tag, and none for an empty one", async () => {
        world.others = [];
        expect(await getTagPrints("t", 1, ANNA)).toEqual({ prints: [] });

        world.tag = { ...world.tag, kind: "tag", ownerId: "ben" };
        await expect(getTagPrints("t", 1, ANNA)).rejects.toThrow(NotFoundError);
    });
});
