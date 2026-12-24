import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
    decodeVectorFile,
    encodeVectorFile,
    faceFrameRelPath,
    quantize,
} from "@private-stock/core";
import { resolveFfmpeg } from "@private-stock/core/server";

/**
 * What a search keeps of its frame (§5f "A face the scan missed"): real ffmpeg, with the models
 * stood in for, since no generated picture has a face on it for them to find.
 */

const state = vi.hoisted(() => ({ dataDir: "" }));

vi.mock("@private-stock/core/server", async (original) => ({
    ...(await original<typeof import("@private-stock/core/server")>()),
    loadConfig: () => ({ dataDir: state.dataDir }),
}));

vi.mock("./faceAnchors.js", () => ({
    libraryFaces: async () => ({ faces: new Map(), rooms: new Map() }),
}));

vi.mock("../embed/embedder.js", () => ({
    facesInChild: async ({ outPath }: { outPath: string }) => {
        const vector = quantize(Float32Array.from([0.6, 0.8]));

        writeFileSync(
            outPath,
            encodeVectorFile({
                model: "m",
                stageVersion: 1,
                dims: 2,
                vectors: [{ atMs: 1000, square: 0, vector }],
                representatives: [],
            })
        );

        return {
            faces: [
                {
                    vectorIndex: 0,
                    atMs: 1000,
                    x: 0.1,
                    y: 0.2,
                    w: 0.1,
                    h: 0.2,
                    eyes: 40,
                    score: 0.9,
                },
            ],
        };
    },
}));

const { searchFrame } = await import("./faceSearch.js");

let video: string;

beforeAll(async () => {
    state.dataDir = mkdtempSync(path.join(tmpdir(), "ps-face-kept-"));
    video = path.join(state.dataDir, "wide.mp4");
    execFileSync(await resolveFfmpeg(), [
        ...["-v", "error", "-y", "-f", "lavfi"],
        ...["-i", "testsrc2=size=1920x1080:rate=10:duration=2", "-c:v", "mpeg4", video],
    ]);
});

afterAll(() => rmSync(state.dataDir, { recursive: true, force: true }));

describe("keeping a search's frame", () => {
    it("keeps the frame and its vectors, and says where a face's are", async () => {
        const [face] = await searchFrame(video, { id: "kept", mediaId: "m", atMs: 1000 });

        expect(face).toMatchObject({
            self: null,
            kept: { vectorIndex: 0, eyes: 40, score: 0.9, width: 1600, height: 900 },
        });
        expect(existsSync(path.join(state.dataDir, faceFrameRelPath("kept", "webp")))).toBe(true);
        expect(
            decodeVectorFile(
                new Uint8Array(
                    readFileSync(path.join(state.dataDir, faceFrameRelPath("kept", "vec")))
                )
            ).vectors
        ).toHaveLength(1);
    }, 60_000);

    it("keeps nothing of an uploaded picture, which has no item to add a face to", async () => {
        const [face] = await searchFrame(video, { id: "upload", mediaId: null, atMs: 1000 });

        expect(face?.kept).toBeUndefined();
        expect(existsSync(path.join(state.dataDir, faceFrameRelPath("upload", "webp")))).toBe(
            false
        );
    }, 60_000);
});
