import { describe, expect, it } from "vitest";

import {
    POSE_JOINTS,
    POSE_LOOK_DIMS,
    POSE_SIDE,
    decodeBodies,
    decodePoseLog,
    emptyPoseInput,
    encodePoseFile,
    encodePoseRecord,
    isFlat,
    poseJointsOf,
    writePoseInput,
    type PoseFile,
} from "./pose.js";

const joints = (x: number, y: number, confidence: number): Float32Array =>
    Float32Array.from(Array.from({ length: POSE_JOINTS }, () => [x, y, confidence]).flat());

describe("the model's square", () => {
    // Two 4×2 pictures side by side: red, then blue.
    const rgb = Uint8Array.from(
        Array.from({ length: 2 * 8 }, (_, i) => (i % 8 < 4 ? [200, 0, 10] : [10, 0, 200])).flat()
    );
    const plane = POSE_SIDE * POSE_SIDE;

    it("shows each region in its own cell, blue first, padded below", () => {
        const input = emptyPoseInput();

        writePoseInput(rgb, 8, { x: 0, y: 0, width: 4, height: 2 }, 0, 2, input);
        writePoseInput(rgb, 8, { x: 4, y: 0, width: 4, height: 2 }, 3, 2, input);

        const at = (x: number, y: number) => [0, 1, 2].map((c) => input[c * plane + y * 640 + x]);

        expect(at(5, 5)).toEqual([10, 0, 200]);
        // To its very edge: nothing of the picture beside it on the sheet.
        expect(at(319, 159)).toEqual([10, 0, 200]);
        expect(at(5, 165)).toEqual([114, 114, 114]);
        expect(at(325, 325)).toEqual([200, 0, 10]);
        expect(at(5, 400)).toEqual([114, 114, 114]);
    });

    it("tells a flat picture from one with something in it", () => {
        expect(
            isFlat(new Uint8Array(300).fill(40), 10, { x: 0, y: 0, width: 10, height: 10 })
        ).toBe(true);
        expect(isFlat(rgb, 8, { x: 0, y: 0, width: 8, height: 2 })).toBe(false);
    });
});

describe("decodeBodies", () => {
    const wide = { x: 0, y: 0, width: 200, height: 100 };

    it("gives each body to the cell its middle is in, placed within that picture", () => {
        const boxes = Float32Array.from([340, 20, 440, 140, 0.9]);
        const found = decodeBodies(boxes, joints(480, 80, 0.7), [wide, wide], 2);

        expect(found[0]).toEqual([]);
        expect(found[1]).toHaveLength(1);
        // The cell is 320 across and shows the picture 320×160 from its top left.
        expect(found[1][0][0]).toBeCloseTo(0.5);
        expect(found[1][0][1]).toBeCloseTo(0.5);
        expect(found[1][0][2]).toBeCloseTo(0.7);
    });

    it("drops a guess, and a body in a cell with no picture", () => {
        const boxes = Float32Array.from([10, 10, 60, 60, 0.3, 340, 340, 400, 400, 0.9]);
        const both = Float32Array.from([...joints(20, 20, 1), ...joints(350, 350, 1)]);

        expect(decodeBodies(boxes, both, [wide], 2)).toEqual([[]]);
    });
});

describe("poses on disk", () => {
    const file: PoseFile = {
        stageVersion: 1,
        aspect: 16 / 9,
        bodies: [
            { atMs: 6000, joints: joints(0.25, 1.02, 0.8) },
            { atMs: null, joints: joints(0.5, 1.4, 0.9) },
        ],
    };

    const looks = Int8Array.from({ length: 2 * POSE_LOOK_DIMS }, (_, i) => i - 64);

    it("comes back within a step of where it was", () => {
        const { records, length } = decodePoseLog(
            encodePoseRecord("a", encodePoseFile(file), looks)
        );

        expect(length).toBeGreaterThan(0);
        expect(records[0].mediaId).toBe("a");
        expect(records[0].aspect).toBeCloseTo(16 / 9);
        expect([...records[0].atMs]).toEqual([6000, -1]);

        expect(records[0].looks).toEqual(looks);

        const [x, y, confidence] = poseJointsOf(records[0], 0);

        expect(Math.abs(x - 0.25)).toBeLessThan(0.003);
        expect(Math.abs(y - 1.02)).toBeLessThan(0.003);
        expect(Math.abs(confidence - 0.8)).toBeLessThan(0.003);
        // Well out of the picture: nothing is claimed of it.
        expect(poseJointsOf(records[0], 1)[2]).toBe(0);
    });

    it("reads a record from before looks were kept, without one", () => {
        const { records } = decodePoseLog(
            encodePoseRecord("a", encodePoseFile(file), new Int8Array())
        );

        expect(records[0].atMs).toHaveLength(2);
        expect(records[0].looks.every((value) => value === 0)).toBe(true);
    });

    it("leaves a record cut short for the next read", () => {
        const whole = encodePoseRecord("a", encodePoseFile(file), looks);
        const log = new Uint8Array(whole.length * 2 - 20);

        log.set(whole);
        log.set(whole.subarray(0, whole.length - 20), whole.length);

        expect(decodePoseLog(log)).toMatchObject({
            records: [{ mediaId: "a" }],
            length: whole.length,
        });
    });
});
