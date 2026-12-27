import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Frames read ahead for tags' pages (§6 "Prints are read ahead"): what is read, what is remembered
 * and what is let go. ffmpeg and the rows are stood in for.
 */

const dataDir = mkdtempSync(path.join(tmpdir(), "ps-tagprints-"));

interface Row {
    mediaId: string;
    kind: string;
    foundAtMs: number;
    atMs: number;
    relPath: string | null;
}
interface Face {
    mediaId: string;
    atMs: number;
    fileId: string;
    size: number;
    mtime: number;
    durationMs: number;
    loved: 0 | 1;
}

const state = vi.hoisted(() => ({
    rows: new Map<string, unknown>(),
    faces: new Map<string, unknown[]>(),
    clips: [] as unknown[],
    stale: [] as unknown[],
    unreadable: new Set<string>(),
    reads: 0,
    progress: [] as unknown[],
}));
const rows = state.rows as Map<string, Row>;
const keyOf = (row: { mediaId: string; kind: string; foundAtMs: number }): string =>
    `${row.mediaId}:${row.kind}:${row.foundAtMs}`;

vi.mock("@private-stock/db", () => ({
    db: {},
    settingRepo: {
        set: (_key: string, value: object) => state.progress.push({ ...value }),
    },
    printFrameRepo: {
        stale: () => state.stale,
        clipsOwed: () => state.clips,
        performersWithFaces: () => [...state.faces.keys()],
        facesFor: (tagId: string) =>
            (state.faces.get(tagId) as Face[])
                .map((face) => ({
                    face,
                    row: rows.get(keyOf({ ...face, kind: "face", foundAtMs: face.atMs })),
                }))
                .filter(({ row }) => !row || row.relPath !== null)
                .map(({ face, row }) => ({ ...face, readyAt: row ? Date.now() : null })),
        upsert: (row: Row) => rows.set(keyOf(row), row),
        remove: (row: Row) => rows.delete(keyOf(row)),
    },
}));
vi.mock("@private-stock/core/server", async (original) => ({
    ...(await original<typeof import("@private-stock/core/server")>()),
    loadConfig: () => ({ dataDir }),
}));
vi.mock("../media/sourcePath.js", () => ({
    resolveSource: (fileId: string) => ({ absolutePath: path.join(dataDir, "media", fileId) }),
}));
vi.mock("../media/tagPicture.js", () => ({
    seenAt: async ({ atMs }: { atMs: number }) => atMs + 250.4,
}));
vi.mock("../media/frames.js", () => ({
    extractFrame: async (input: string, output: string) => {
        state.reads += 1;
        if (state.unreadable.has(path.basename(input))) throw new Error("bad file");
        mkdirSync(path.dirname(output), { recursive: true });
        writeFileSync(output, "frame");
    },
}));
vi.mock("../queue.js", () => ({ enqueue: vi.fn() }));
vi.mock("../eventLoop.js", () => ({ breathe: async (since: number) => since }));

const { runTagPrints, tagPrintsOwed } = await import("./tagPrints.js");

const face = (n: number, { there = true } = {}): Face => {
    const fileId = `file-${n}`;

    mkdirSync(path.join(dataDir, "media"), { recursive: true });
    if (there) writeFileSync(path.join(dataDir, "media", fileId), "video");

    return {
        mediaId: `media-${String(n).padStart(4, "0")}`,
        atMs: 9_000,
        fileId,
        size: 1,
        mtime: 1,
        durationMs: 100_000,
        loved: 0,
    };
};

beforeEach(() => {
    rmSync(path.join(dataDir, "media"), { recursive: true, force: true });
    state.rows.clear();
    state.faces.clear();
    state.clips = [];
    state.stale = [];
    state.unreadable.clear();
    state.reads = 0;
    state.progress = [];
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

describe("reading prints ahead", () => {
    it("reads six faces of a performer once, at the frame really seen", async () => {
        state.faces.set(
            "jane",
            Array.from({ length: 10 }, (_, n) => face(n))
        );

        await runTagPrints();
        await runTagPrints();

        expect(state.reads).toBe(6);
        expect(rows.size).toBe(6);
        for (const row of rows.values()) {
            expect(row).toMatchObject({ kind: "face", foundAtMs: 9_000, atMs: 9_250 });
            expect(existsSync(path.join(dataDir, row.relPath!))).toBe(true);
        }
        expect(tagPrintsOwed()).toBe(false);
    });

    it("remembers a moment that cannot be read, and leaves one whose library is away", async () => {
        state.faces.set("jane", [face(1), face(2, { there: false })]);
        state.unreadable.add("file-1");

        await runTagPrints();
        await runTagPrints();

        expect(state.reads).toBe(1);
        expect([...rows.values()]).toMatchObject([{ mediaId: "media-0001", relPath: null }]);
        expect(state.progress.at(-1)).toEqual({ performers: 1, ready: 0, away: 1, clips: 0 });
    });

    it("stops after its share, says there is more, and finishes next time", async () => {
        for (let tag = 0; tag < 30; tag += 1) {
            state.faces.set(
                `tag-${tag}`,
                Array.from({ length: 6 }, (_, n) => face(tag * 6 + n))
            );
        }

        await runTagPrints();
        expect(rows.size).toBe(150);
        expect(tagPrintsOwed()).toBe(true);
        expect(state.progress[0]).toEqual({ performers: 30, ready: 0, away: 0, clips: 0 });
        expect(state.progress.at(-1)).toEqual({ performers: 30, ready: 25, away: 0, clips: 0 });

        await runTagPrints();
        expect(rows.size).toBe(180);
        expect(tagPrintsOwed()).toBe(false);
        expect(state.progress.at(-1)).toMatchObject({ performers: 30, ready: 30 });
    });

    it("reads clips at their start, and removes what nothing asks for", async () => {
        const old = path.join(dataDir, "prints", "old.webp");

        mkdirSync(path.dirname(old), { recursive: true });
        writeFileSync(old, "frame");
        state.stale = [{ mediaId: "gone", kind: "face", foundAtMs: 1, relPath: "prints/old.webp" }];
        state.clips = [face(1)];

        await runTagPrints();

        expect(existsSync(old)).toBe(false);
        expect([...rows.values()]).toMatchObject([{ kind: "clip", atMs: 9_000 }]);
        expect(state.progress).toMatchObject([{ clips: 1 }, { clips: 0 }]);
    });
});
