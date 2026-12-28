import { describe, expect, it } from "vitest";

import {
    POSE_JOINTS,
    decodePoseLog,
    encodePoseFile,
    encodePoseRecord,
    type PoseEntry,
} from "./pose.js";
import {
    askPose,
    bodyBox,
    emptyPoseScores,
    fusePoseScores,
    isComparable,
    scorePoses,
} from "./poseMatch.js";

/** A standing body, both arms down, its right arm raised, or lying; joints in COCO's order. */
const STANDING: [number, number][] = [
    [0.5, 0.1],
    [0.52, 0.08],
    [0.48, 0.08],
    [0.54, 0.09],
    [0.46, 0.09],
    [0.58, 0.22],
    [0.42, 0.22],
    [0.6, 0.36],
    [0.4, 0.36],
    [0.61, 0.5],
    [0.39, 0.5],
    [0.55, 0.52],
    [0.45, 0.52],
    [0.55, 0.72],
    [0.45, 0.72],
    [0.55, 0.92],
    [0.45, 0.92],
];
const RAISED = STANDING.map((at, i): [number, number] =>
    i === 8 ? [0.32, 0.14] : i === 10 ? [0.28, 0.02] : at
);
const LYING = STANDING.map(([x, y]): [number, number] => [y, 1 - x]);

const body = (at: readonly [number, number][], confidence = 0.9): Float32Array =>
    Float32Array.from(at.flatMap(([x, y]) => [x, y, confidence]));
const flipped = (at: readonly [number, number][]): [number, number][] => {
    const other = [0, 2, 1, 4, 3, 6, 5, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15];

    return other.map((from) => [1 - at[from][0], at[from][1]]);
};

const entryOf = (bodies: Float32Array[], aspect = 1): PoseEntry =>
    decodePoseLog(
        encodePoseRecord(
            "x",
            encodePoseFile({
                stageVersion: 1,
                aspect,
                bodies: bodies.map((joints, i) => ({ atMs: i, joints })),
            }),
            new Int8Array()
        )
    ).records[0];

const scored = (asked: Float32Array, entry: PoseEntry) => {
    const question = askPose(asked, 1);
    const scores = emptyPoseScores(question, entry.atMs.length);

    scorePoses(question, entry, 0, scores);

    return { scores, fused: fusePoseScores(scores) };
};
const order = (fused: Float32Array) => [...fused.keys()].sort((a, b) => fused[b] - fused[a]);

describe("matching a pose", () => {
    it("puts the same pose first, then the nearly same, then another", () => {
        const { fused, scores } = scored(
            body(RAISED),
            entryOf([body(LYING), body(STANDING), body(RAISED)])
        );

        expect(order(fused)).toEqual([2, 1, 0]);
        expect(scores.limbs[0][2]).toBeGreaterThan(0.99);
        expect(scores.places[0][2]).toBeGreaterThan(0.99);
    });

    it("takes a mirror image as the same pose", () => {
        const { fused } = scored(body(RAISED), entryOf([body(STANDING), body(flipped(RAISED))]));

        expect(order(fused)[0]).toBe(1);
    });

    it("knows a limb's direction wherever the body is, and its place only in a like shape", () => {
        const small = STANDING.map(([x, y]): [number, number] => [x / 2, y / 2]);
        // The same body in a picture twice as wide: half as far across it.
        const wide = STANDING.map(([x, y]): [number, number] => [x / 2, y]);
        const near = scored(body(STANDING), entryOf([body(small)])).scores;
        const apart = scored(body(STANDING), entryOf([body(wide)], 2)).scores;

        expect(near.limbs[0][0]).toBeGreaterThan(0.99);
        expect(near.places[0][0]).toBeLessThan(0.5);
        expect(apart.limbs[0][0]).toBeGreaterThan(0.99);
        expect(apart.places[0][0]).toBe(-1);
    });

    it("compares nothing with a body that hardly shows", () => {
        const head = Float32Array.from(body(STANDING), (value, i) =>
            i % 3 === 2 && i > 4 * 3 + 2 ? 0.1 : value
        );

        expect(isComparable(body(STANDING), 1)).toBe(true);
        expect(isComparable(head, 1)).toBe(false);
        // Hardly showing, and in a picture of another shape.
        expect([...scored(body(STANDING), entryOf([head], 2)).fused]).toEqual([-1]);
    });
});

describe("bodyBox", () => {
    it("goes round the joints it is sure of, within the picture", () => {
        const joints = body(STANDING);

        joints[(POSE_JOINTS - 1) * 3 + 2] = 0.1;
        joints[0] = 0.99;

        const box = bodyBox(joints);

        expect(box.x + box.width).toBe(1);
        expect(box.x).toBeCloseTo(0.36);
        expect(box.y + box.height).toBeCloseTo(0.95);
    });
});
