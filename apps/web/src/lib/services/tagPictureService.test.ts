import { beforeEach, describe, expect, it, vi } from "vitest";

import { NotFoundError, ValidationError } from "@private-stock/core";

import type { AuthContext } from "../auth/withAuth";

/**
 * Choosing a tag's picture (§6 "A tag's picture"): who may, that the picture is cut from the
 * original with the crop asked for, and that taking it back hands over to the automatic one.
 */

interface TagFixture {
    id: string;
    kind: string;
    name: string;
    ownerId: string | null;
}

let tags: TagFixture[] = [];
let upserted: Record<string, unknown>[] = [];
let removedRows: string[] = [];
let effective = new Map<string, Record<string, unknown>>();
let carriers: Record<string, unknown>[] = [];
let spawned: string[][] = [];
let mediaKind = "video";
let copied: string[][] = [];

vi.mock("node:child_process", () => ({
    execFile: (
        _binary: string,
        args: string[],
        _options: unknown,
        callback: (error: Error | null, result: { stdout: string; stderr: string }) => void
    ) => {
        spawned.push(args);
        callback(null, { stdout: "", stderr: "" });
    },
}));

vi.mock("node:fs/promises", () => ({
    copyFile: (from: string, to: string) => {
        copied.push([from, to]);

        return Promise.resolve();
    },
    mkdir: () => Promise.resolve(),
    rm: () => Promise.resolve(),
    readFile: () => Promise.resolve(Buffer.from("bytes")),
    stat: () => Promise.resolve({ size: 1024 }),
}));

vi.mock("@private-stock/core/server", async () => {
    const actual = await vi.importActual<typeof import("@private-stock/core/server")>(
        "@private-stock/core/server"
    );
    const path = await import("node:path");

    return {
        ...actual,
        loadConfig: () => ({ dataDir: path.resolve("/data") }),
        dataPaths: () => ({ tags: path.resolve("/data/tags") }),
        resolveFfmpeg: () => Promise.resolve("/usr/bin/ffmpeg"),
    };
});

vi.mock("@private-stock/db", async () => {
    const { readPlanMock } = await import("./readPlanMock");
    const mocked = {
        tagRepo: { findById: (id: string) => tags.find((tag) => tag.id === id) },
        mediaRepo: {
            findDetail: (mediaId: string) =>
                mediaId === "m1"
                    ? { id: "m1", kind: mediaKind, rootId: "r1", relPath: "a.mp4" }
                    : null,
        },
        mediaRootRepo: { findById: () => ({ id: "r1", path: "/media" }) },
        tagPictureRepo: {
            upsert: (input: Record<string, unknown>) => {
                upserted.push(input);

                return { ...input, generatedAt: "2026-10-07 12:00:00" };
            },
            remove: (tagId: string, source: string) => {
                removedRows.push(`${tagId}:${source}`);

                return {
                    tagId,
                    source,
                    relPath: `tags/${tagId.slice(0, 2)}/${tagId}-user-large.webp`,
                    smallRelPath: `tags/${tagId.slice(0, 2)}/${tagId}-user-small.webp`,
                };
            },
            effectiveFor: () => effective,
            carrierPictures: (ids: string[]) =>
                carriers.filter((row) => ids.includes(row.keywordId as string)),
        },
    };

    return {
        ...mocked,
        ...(await readPlanMock({
            mediaRepo: mocked.mediaRepo,
            tagRepo: mocked.tagRepo,
            tagPictureRepo: mocked.tagPictureRepo,
        })),
    };
});

const { clearTagPicture, keepTagPicture, setTagPicture, shownPicturesFor } =
    await import("./tagPictureService");

const AUTH: AuthContext = {
    userId: "u-ada",
    email: "ada@example.test",
    displayName: "Ada",
    scopes: [],
    accessibleRootIds: ["r1"],
    domain: null,
    tokenEpoch: 0,
};

const CROP = { x: 0.25, y: 0.1, w: 0.4, h: 0.8 };

beforeEach(() => {
    tags = [
        { id: "jane-tag", kind: "performer", name: "Jane", ownerId: null },
        { id: "bens-tag", kind: "tag", name: "Ben's", ownerId: "u-ben" },
    ];
    upserted = [];
    removedRows = [];
    effective = new Map();
    carriers = [];
    spawned = [];
    mediaKind = "video";
    copied = [];
});

describe("setTagPicture", () => {
    it("lets anybody who can see a library tag choose its picture, cut from the original", async () => {
        const picture = await setTagPicture(
            "jane-tag",
            { mediaId: "m1", atMs: 4200, crop: CROP },
            AUTH
        );

        expect(picture.source).toBe("user");
        expect(upserted[0]).toMatchObject({
            tagId: "jane-tag",
            source: "user",
            mediaId: "m1",
            atMs: 4200,
            crop: CROP,
            setByUserId: "u-ada",
        });

        // The large one from the original at that moment, cropped; the small one from the large.
        const [large, small] = spawned;

        expect(large[large.indexOf("-ss") + 1]).toBe("4.200");
        expect(large[large.indexOf("-i") + 1].replace(/\\/g, "/")).toMatch(/\/media\/a\.mp4$/);
        expect(large[large.indexOf("-vf") + 1]).toMatch(/^crop=/);
        expect(small).not.toContain("-ss");
    });

    it("treats somebody else's private tag as not there", async () => {
        await expect(
            setTagPicture("bens-tag", { mediaId: "m1", atMs: 0, crop: CROP }, AUTH)
        ).rejects.toThrow(NotFoundError);
    });

    it("asks which moment of a video, and needs none of a photograph", async () => {
        await expect(
            setTagPicture("jane-tag", { mediaId: "m1", atMs: null, crop: CROP }, AUTH)
        ).rejects.toThrow(ValidationError);

        mediaKind = "image";
        await setTagPicture("jane-tag", { mediaId: "m1", atMs: null, crop: CROP }, AUTH);

        expect(spawned[0]).not.toContain("-ss");
    });

    it("refuses an item the viewer cannot see", async () => {
        await expect(
            setTagPicture("jane-tag", { mediaId: "elsewhere", atMs: 0, crop: CROP }, AUTH)
        ).rejects.toThrow(NotFoundError);
    });
});

describe("clearTagPicture", () => {
    it("takes back the chosen picture and answers with the one shown instead", async () => {
        effective.set("jane-tag", {
            tagId: "jane-tag",
            source: "auto",
            relPath: "tags/ja/jane-tag-auto-large.webp",
            smallRelPath: "tags/ja/jane-tag-auto-small.webp",
            mediaId: "m1",
            atMs: 1000,
            generatedAt: "2026-10-07 11:00:00",
        });

        const next = await clearTagPicture("jane-tag", AUTH);

        expect(removedRows).toEqual(["jane-tag:user"]);
        expect(next?.source).toBe("auto");
    });
});

describe("keepTagPicture", () => {
    const AUTO = {
        tagId: "jane-tag",
        source: "auto",
        relPath: "tags/ja/jane-tag-auto-large.webp",
        smallRelPath: "tags/ja/jane-tag-auto-small.webp",
        mediaId: "m1",
        atMs: 1000,
        cropX: 0.1,
        cropY: 0.2,
        cropW: 0.3,
        cropH: 0.4,
        generatedAt: "2026-10-07 11:00:00",
    };

    it("copies the automatic picture into a chosen one, at the same moment and crop", async () => {
        effective.set("jane-tag", AUTO);

        const picture = await keepTagPicture("jane-tag", AUTH);

        expect(picture.source).toBe("user");
        expect(upserted[0]).toMatchObject({
            tagId: "jane-tag",
            source: "user",
            relPath: "tags/ja/jane-tag-user-large.webp",
            smallRelPath: "tags/ja/jane-tag-user-small.webp",
            mediaId: "m1",
            atMs: 1000,
            crop: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
            setByUserId: "u-ada",
        });
        expect(copied.map(([from, to]) => [from, to].map((p) => p.replace(/\\/g, "/")))).toEqual([
            [
                expect.stringMatching(/auto-large\.webp$/),
                expect.stringMatching(/user-large\.webp$/),
            ],
            [
                expect.stringMatching(/auto-small\.webp$/),
                expect.stringMatching(/user-small\.webp$/),
            ],
        ]);
        // Copied, never cut again.
        expect(spawned).toEqual([]);
    });

    it("answers with a picture already chosen, without copying anything", async () => {
        effective.set("jane-tag", { ...AUTO, source: "user" });

        const picture = await keepTagPicture("jane-tag", AUTH);

        expect(picture.source).toBe("user");
        expect(copied).toEqual([]);
        expect(upserted).toEqual([]);
    });

    it("has nothing to keep where there is no picture, or the tag is not the viewer's to see", async () => {
        await expect(keepTagPicture("jane-tag", AUTH)).rejects.toThrow(NotFoundError);
        await expect(keepTagPicture("bens-tag", AUTH)).rejects.toThrow(NotFoundError);
    });
});

describe("shownPicturesFor", () => {
    const row = (tagId: string, source = "auto") => ({
        tagId,
        source,
        relPath: `tags/${tagId}-large.webp`,
        smallRelPath: `tags/${tagId}-small.webp`,
        mediaId: "m1",
        atMs: 1000,
        sourcePx: 600,
        generatedAt: "2026-12-24 12:00:00",
    });
    const on = (kind: "performer" | "source", total: number, onItems: 0 | 1 = 0) =>
        Array.from({ length: Math.min(total, 4) }, (_, index) => ({
            ...row(`${kind}-${index}`),
            keywordId: "retired",
            kind,
            total,
            onItems,
        }));
    const shown = () => shownPicturesFor(["retired"], AUTH).get("retired");

    it("draws a keyword on nothing else from who it is on, however few", () => {
        carriers = on("performer", 1);

        expect(shown()).toMatchObject({ source: "carriers", of: "performer" });
    });

    it("leaves a keyword on items its frame until three people have it", () => {
        effective = new Map([["retired", row("retired")]]);
        carriers = on("performer", 2, 1);
        expect(shown()?.source).toBe("auto");

        carriers = on("performer", 3, 1);
        expect(shown()?.source).toBe("carriers");
    });

    it("never replaces a picture somebody chose", () => {
        effective = new Map([["retired", row("retired", "user")]]);
        carriers = on("performer", 8);

        expect(shown()?.source).toBe("user");
    });

    it("shows the kind it is on more of, and performers on a tie", () => {
        carriers = [...on("performer", 2), ...on("source", 3)];
        expect(shown()).toMatchObject({ of: "source", panels: { length: 3 } });

        carriers = [...on("performer", 2), ...on("source", 2)];
        expect(shown()).toMatchObject({ of: "performer", panels: { length: 2 } });
    });
});
