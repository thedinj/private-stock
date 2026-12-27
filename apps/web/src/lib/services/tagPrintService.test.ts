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
    /** Frames read ahead: the real moment by kind, item and the moment asked for. */
    ready: [] as { mediaId: string; kind: "face" | "clip"; foundAtMs: number; atMs: number }[],
    performers: new Map<string, number>(),
    /** The item behind the picture beside the name. */
    beside: null as string | null,
    auto: null as { mediaId: string; tileAtMs: number | null } | null,
    posters: [] as { id: string; atMs: number }[],
    /** Who the keyword is on, and what each of them has. */
    people: [] as {
        id: string;
        items: string[];
        kind?: "performer" | "source";
        honored?: 1;
        portrait?: boolean;
    }[],
};
const personOf = (id: string) => world.people.find((person) => person.id === id);

const answers: Record<string, (...args: never[]) => unknown> = {
    findTag: () => world.tag,
    printPicks: (id: string) => (personOf(id) ? [] : world.picks),
    printOthers: (id: string) => personOf(id)?.items ?? world.others,
    printFacedItems: (id: string) =>
        personOf(id) ? [] : [...new Set(world.faces.map((face) => face.mediaId))],
    printCarriers: () =>
        world.people.map(({ id, kind, honored }) => ({
            id,
            name: id,
            kind: kind ?? "performer",
            ownerId: null,
            honored: honored ?? null,
            favorite: null,
            picked: 0,
        })),
    printReadyItems: () => [
        ...new Set(world.ready.filter((row) => row.kind === "face").map((row) => row.mediaId)),
    ],
    printReady: () => world.ready,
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
vi.mock("./tagPictureService", () => ({
    picturesReads: function* ([id]: string[]) {
        return new Map(
            personOf(id!)?.portrait ? [[id, { url: `/portrait/${id}`, mediaId: null }]] : []
        );
    },
}));
vi.mock("./spriteThumb", () => ({
    spriteTileUrl: (mediaId: string, atMs: number, crop: string) =>
        `/tile/${mediaId}/${atMs}/${crop}`,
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
        ready: [],
        performers: new Map(),
        beside: null,
        auto: null,
        posters: [],
        people: [],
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

        expect(print).toMatchObject({
            frame: "tile",
            atMs: 9_000,
            why: "other",
            previewUrl: "/tile/o1/9000/whole",
        });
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

describe("a keyword's people", () => {
    const names = (prints: { person: { name: string } | null }[]) =>
        prints.map((print) => print.person?.name ?? null).sort();

    beforeEach(() => {
        world.tag = { ...world.tag, kind: "tag" };
        world.others = [];
        world.people = [
            { id: "ada", items: ["a1", "a2"] },
            { id: "bea", items: ["b1"] },
            { id: "cat", items: ["c1"] },
        ];
    });

    it("head its page, a different one to each print", async () => {
        const { prints } = await getTagPrints("t", 1, ANNA);

        expect(names(prints)).toEqual(["ada", "bea", "cat"]);
    });

    it("take over from its own items at three, and only fill the gaps below that", async () => {
        world.others = ["o1", "o2"];
        expect(names((await getTagPrints("t", 1, ANNA)).prints)).toEqual(["ada", "bea", "cat"]);

        world.people.pop();
        const { prints } = await getTagPrints("t", 1, ANNA);

        expect(prints.map((print) => print.mediaId)).toEqual(expect.arrayContaining(["o1", "o2"]));
        expect(prints.filter((print) => print.person)).toHaveLength(1);
    });

    it("go round again when there are fewer than three", async () => {
        world.people = [{ id: "ada", items: ["a1"] }];
        world.posters = [
            { id: "p1", atMs: 30_000 },
            { id: "p2", atMs: 70_000 },
        ];

        expect(names((await getTagPrints("t", 1, ANNA)).prints)).toEqual(["ada", "ada", "ada"]);
    });

    it("are shown by their own picture before a video that may be of somebody else", async () => {
        world.people[1] = { id: "bea", items: ["pair"], portrait: true };
        world.performers = new Map([["pair", 2]]);

        const { prints } = await getTagPrints("t", 1, ANNA);

        expect(prints.find((print) => print.person?.name === "bea")).toMatchObject({
            url: "/portrait/bea",
            mediaId: null,
        });
    });

    it("do not share a video while one of them has another", async () => {
        world.people = [
            { id: "ada", items: ["both", "a2"] },
            { id: "bea", items: ["both", "b2"] },
            { id: "cat", items: ["both", "c2"] },
        ];

        for (let day = 0; day < 20; day += 1) {
            const { prints } = await getTagPrints("t", day, ANNA);

            expect(new Set(prints.map((print) => print.mediaId)).size).toBe(3);
        }
    });

    it("are performers or sources, whichever there are more of", async () => {
        world.people.push(
            ...["s1", "s2", "s3", "s4"].map((id) => ({
                id,
                items: [`${id}-item`],
                kind: "source" as const,
            }))
        );

        const { prints } = await getTagPrints("t", 1, ANNA);

        expect(prints.every((print) => print.person?.kind === "source")).toBe(true);
    });
});

describe("frames read ahead", () => {
    const items = Array.from({ length: 12 }, (_, i) => `v${i}`);
    const readied = (mediaId: string) => ({
        mediaId,
        kind: "face" as const,
        foundAtMs: 9_000,
        atMs: 10_250,
    });
    const loved = (mediaId: string): PickRow => ({
        source: "loved",
        id: mediaId,
        mediaId,
        atMs: null,
        tagged: null,
    });

    beforeEach(() => {
        world.others = items;
        world.faces = items.map((id) => face(id, 9_000));
    });

    it("are all a page shows once there are enough, at their real moment", async () => {
        world.ready = items.slice(0, 6).map(readied);
        world.picks = [loved("v1"), loved("v9")];

        const prints = await manyDays();

        expect(prints).toHaveLength(180);
        expect(prints.every((print) => print.frame === "ready" && print.atMs === 10_250)).toBe(
            true
        );
        expect(prints[0]!.url).toBe(`/api/media/${prints[0]!.mediaId}/still?at=10250`);
        expect(items.slice(0, 6)).toEqual(
            expect.arrayContaining([...new Set(prints.map((print) => print.mediaId))])
        );
    });

    it("do not narrow the draw while there are too few", async () => {
        world.ready = items.slice(0, 2).map(readied);

        const prints = await manyDays();

        expect(prints.some((print) => print.frame === "tile")).toBe(true);
        expect(prints.some((print) => print.frame === "ready")).toBe(true);
    });

    it("show a clip's opening without a wait", async () => {
        world.picks = [{ source: "clip", id: "c1", mediaId: "v0", atMs: 3_000, tagged: 1 }];
        world.ready = [{ mediaId: "v0", kind: "clip", foundAtMs: 3_000, atMs: 3_000 }];

        const clip = (await manyDays()).find((print) => print.key === "c1");

        expect(clip).toMatchObject({ frame: "ready", url: "/api/media/v0/still?at=3000" });
    });
});
