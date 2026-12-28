import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { afterAll, describe, expect, it, vi } from "vitest";

import {
    EMBED_DIMS,
    POSE_JOINTS,
    POSE_LOG_REL_PATH,
    POSE_LOOK_DIMS,
    decodePoseLog,
    encodePoseFile,
    encodeVectorFile,
    normaliseVector,
    quantize,
    vectorFileRelPath,
} from "@private-stock/core";
import { briefLook } from "@private-stock/core/server";

import type { PoseRequest } from "../embed/protocol.js";
import type { JobRow } from "../queue.js";

/** The `pose` job's log record: the item's bodies, each with how its moment looks (§5e). */

const dataDir = mkdtempSync(path.join(tmpdir(), "ps-pose-"));

afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

vi.mock("@private-stock/core/server", async (original) => ({
    ...(await original<typeof import("@private-stock/core/server")>()),
    loadConfig: () => ({ dataDir }),
}));
vi.mock("@private-stock/db", () => ({ mediaRepo: { findBasic: () => ({ kind: "video" }) } }));
vi.mock("../media/twin.js", () => ({ settledTwin: () => null, placeDataFile: vi.fn() }));
vi.mock("../throttle.js", () => ({ threadsPerJob: () => 1 }));
vi.mock("./momentSources.js", () => ({
    absolute: (relPath: string) => path.join(dataDir, relPath),
    momentSources: () => [{}],
}));
vi.mock("../embed/embedder.js", () => ({
    poseInChild: async ({ outPath }: PoseRequest) => {
        const joints = new Float32Array(POSE_JOINTS * 3).fill(0.5);
        const bodies = [0, 6000].map((atMs) => ({ atMs, joints }));

        mkdirSync(path.dirname(outPath), { recursive: true });
        writeFileSync(outPath, encodePoseFile({ stageVersion: 2, aspect: 1, bodies }));

        return { moments: 2, bodies: 2 };
    },
}));

const { runPose } = await import("./pose.js");

const along = (axis: number): Float32Array => {
    const vector = new Float32Array(EMBED_DIMS).fill(0.01);

    vector[axis] = 1;

    return normaliseVector(vector);
};
const likeness = (a: Int8Array, b: Int8Array): number =>
    a.reduce((sum, value, i) => sum + value * b[i], 0) / Math.hypot(...a) / Math.hypot(...b);
const run = async (mediaId: string) => {
    await runPose({ mediaId, fileId: "f" } as JobRow);

    const { records } = decodePoseLog(readFileSync(path.join(dataDir, POSE_LOG_REL_PATH)));

    return records.find((record) => record.mediaId === mediaId)!;
};

describe("runPose", () => {
    it("keeps with each body how its own moment looks", async () => {
        const vectors = path.join(dataDir, vectorFileRelPath("looked"));

        mkdirSync(path.dirname(vectors), { recursive: true });
        writeFileSync(
            vectors,
            encodeVectorFile({
                model: "m",
                stageVersion: 1,
                dims: EMBED_DIMS,
                vectors: [0, 6000].map((atMs, i) => ({
                    atMs,
                    square: 0,
                    vector: quantize(along(i * 100)),
                })),
                representatives: [0],
            })
        );

        const { atMs, looks } = await run("looked");
        const expected = briefLook(along(100));

        expect([...atMs]).toEqual([0, 6000]);
        expect(likeness(looks.subarray(POSE_LOOK_DIMS), expected)).toBeGreaterThan(0.99);
        expect(likeness(looks.subarray(0, POSE_LOOK_DIMS), expected)).toBeLessThan(0.9);
    });

    it("keeps the poses of an item nothing has looked at", async () => {
        const { atMs, looks } = await run("unlooked");

        expect(atMs).toHaveLength(2);
        expect(looks.every((value) => value === 0)).toBe(true);
    });
});
