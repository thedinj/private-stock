import type { Rect } from "./embedding.js";
import { ValidationError } from "./errors.js";

/**
 * How bodies are held (`docs/design/same-pose-and-find.md`): the arithmetic around the model that
 * finds them, and the bytes they are stored as.
 *
 * Pure, as `embedding.ts` is, so the worker writes and the web app reads one format. RTMO finds
 * every body in a picture at once, seventeen joints each, in COCO's order: nose, eyes, ears, then
 * left and right of shoulders, elbows, wrists, hips, knees and ankles.
 */

/** The side of the square the model sees. */
export const POSE_SIDE = 640;

export const POSE_JOINTS = 17;

/**
 * Sprite tiles to a model run, two by two on one canvas. A run costs the same whatever is on it,
 * and measured on the library four tiles to a run read as many bodies as one; nine lost some.
 */
export const POSE_GRID = 2;

/** Below this the model is guessing. The trial's own line, which its matching was judged at. */
const BODY_SCORE_MIN = 0.4;

/** What the model expects around a picture that does not fill its square. */
const PADDING = 114;

/** A picture flatter than this is black, or a title card's background: nobody is in it. */
const FLAT_DEVIATION = 8;

/** Whether a region is all but one color. */
export const isFlat = (rgb: Uint8Array, imageWidth: number, rect: Rect): boolean => {
    let sum = 0;
    let squares = 0;
    let count = 0;

    for (let y = Math.floor(rect.y); y < Math.floor(rect.y + rect.height); y += 1) {
        const from = (y * imageWidth + Math.floor(rect.x)) * 3;
        const to = from + Math.floor(rect.width) * 3;

        for (let i = from; i < to; i += 1) {
            sum += rgb[i];
            squares += rgb[i] * rgb[i];
        }

        count += to - from;
    }

    const mean = sum / Math.max(1, count);

    return Math.sqrt(Math.max(0, squares / Math.max(1, count) - mean * mean)) <= FLAT_DEVIATION;
};

/** The model's square, empty. */
export const emptyPoseInput = (): Float32Array =>
    new Float32Array(3 * POSE_SIDE * POSE_SIDE).fill(PADDING);

/** Where cell `cell` of a `grid` by `grid` canvas shows a region of this shape. */
const placeIn = (cell: number, grid: number, rect: Rect): Rect => {
    const side = Math.floor(POSE_SIDE / grid);
    const scale = Math.min(side / rect.width, side / rect.height);

    return {
        x: (cell % grid) * side,
        y: Math.floor(cell / grid) * side,
        width: Math.floor(rect.width * scale),
        height: Math.floor(rect.height * scale),
    };
};

/**
 * Write a region of an RGB image into one cell of the model's square: blue first, as it was
 * trained, 0-255, channel-planar, at the top left of the cell.
 */
export const writePoseInput = (
    rgb: Uint8Array,
    imageWidth: number,
    rect: Rect,
    cell: number,
    grid: number,
    out: Float32Array
): void => {
    const plane = POSE_SIDE * POSE_SIDE;
    const place = placeIn(cell, grid, rect);
    const left = Math.floor(rect.x);
    const top = Math.floor(rect.y);
    const lastX = Math.floor(rect.width) - 1;
    const lastY = Math.floor(rect.height) - 1;

    for (let y = 0; y < place.height; y += 1) {
        const sy = Math.min(lastY, Math.max(0, ((y + 0.5) * rect.height) / place.height - 0.5));
        const y0 = Math.floor(sy);
        const y1 = Math.min(lastY, y0 + 1);
        const ay = sy - y0;

        for (let x = 0; x < place.width; x += 1) {
            const sx = Math.min(lastX, Math.max(0, ((x + 0.5) * rect.width) / place.width - 0.5));
            const x0 = Math.floor(sx);
            const x1 = Math.min(lastX, x0 + 1);
            const ax = sx - x0;
            const at = (place.y + y) * POSE_SIDE + place.x + x;

            for (let channel = 0; channel < 3; channel += 1) {
                const value = (px: number, py: number): number =>
                    rgb[((top + py) * imageWidth + left + px) * 3 + 2 - channel];

                out[channel * plane + at] =
                    (value(x0, y0) * (1 - ax) + value(x1, y0) * ax) * (1 - ay) +
                    (value(x0, y1) * (1 - ax) + value(x1, y1) * ax) * ay;
            }
        }
    }
};

/** One body: `x, y, confidence` a joint, places as fractions of the picture it is in. */
export type BodyJoints = Float32Array;

/**
 * The bodies the model found, by the cell each is in.
 *
 * `boxes` is five numbers a body, corners then score; `joints` three a joint. A body belongs to
 * the cell its middle is in, and its joints may run past that cell's edge: the model guesses at
 * what is out of frame, and says how sure it is.
 */
export const decodeBodies = (
    boxes: Float32Array,
    joints: Float32Array,
    rects: readonly Rect[],
    grid: number
): BodyJoints[][] => {
    const side = Math.floor(POSE_SIDE / grid);
    const found: BodyJoints[][] = rects.map(() => []);

    for (let body = 0; body * 5 < boxes.length; body += 1) {
        const [x1, y1, x2, y2, score] = boxes.subarray(body * 5, body * 5 + 5);
        const column = Math.floor((x1 + x2) / 2 / side);
        const row = Math.floor((y1 + y2) / 2 / side);
        const cell = row * grid + column;

        if (score < BODY_SCORE_MIN || column < 0 || column >= grid || !(cell in rects)) continue;

        const place = placeIn(cell, grid, rects[cell]);
        const own = joints.slice(body * POSE_JOINTS * 3, (body + 1) * POSE_JOINTS * 3);

        for (let i = 0; i < own.length; i += 3) {
            own[i] = (own[i] - place.x) / place.width;
            own[i + 1] = (own[i + 1] - place.y) / place.height;
        }

        found[cell].push(own);
    }

    return found;
};

/** How far past the picture's edge a joint is still kept, as a fraction of it: the trial's line. */
export const POSE_MARGIN = 0.05;
/** What one step of a stored joint's place is, as a fraction of the picture. */
export const POSE_STEP = (1 + 2 * POSE_MARGIN) / 255;

/** Bytes a body: its moment, then x, y and confidence a joint. */
const BODY_BYTES = 4 + POSE_JOINTS * 3;

const HEADER_BYTES = 12;
const MAGIC = [0x50, 0x53, 0x50, 0x4f]; // "PSPO"
const FORMAT = 1;

/** An item's bodies, as `pose/<xx>/<mediaId>.pose` and the log hold them. */
export interface PoseFile {
    stageVersion: number;
    /** Width over height of the pictures they were read in: a joint's place is a fraction of each. */
    aspect: number;
    bodies: { atMs: number | null; joints: BodyJoints }[];
}

/**
 * Bytes on disk: magic, format, stage version, shape and count, then the bodies.
 *
 * Eight bits a number. A step is under a pixel of the tile it was read from, and the whole
 * library's bodies are held in memory to be searched. A joint too far out of the picture keeps its
 * place in the row with no confidence.
 */
export const encodePoseFile = ({ stageVersion, aspect, bodies }: PoseFile): Uint8Array => {
    const bytes = new Uint8Array(HEADER_BYTES + 4 + bodies.length * BODY_BYTES);
    const view = new DataView(bytes.buffer);

    bytes.set(MAGIC, 0);
    bytes[4] = FORMAT;
    view.setUint16(6, stageVersion, true);
    view.setFloat32(8, aspect, true);
    view.setUint32(HEADER_BYTES, bodies.length, true);

    let at = HEADER_BYTES + 4;

    for (const { atMs, joints } of bodies) {
        view.setInt32(at, atMs ?? -1, true);
        at += 4;

        for (let i = 0; i < joints.length; i += 3) {
            const inside = [joints[i], joints[i + 1]].every(
                (value) => value >= -POSE_MARGIN && value <= 1 + POSE_MARGIN
            );

            if (inside) {
                bytes[at] = Math.round((joints[i] + POSE_MARGIN) / POSE_STEP);
                bytes[at + 1] = Math.round((joints[i + 1] + POSE_MARGIN) / POSE_STEP);
                bytes[at + 2] = Math.round(Math.min(1, Math.max(0, joints[i + 2])) * 255);
            }

            at += 3;
        }
    }

    return bytes;
};

/** Numbers a body's look is kept in (`server/poseLook.ts`). */
export const POSE_LOOK_DIMS = 64;

/** An item's bodies as they are searched: the stored bytes, a hundredth the objects. */
export interface PoseEntry {
    mediaId: string;
    aspect: number;
    /** By body: its moment, or -1 in a photograph. */
    atMs: Int32Array;
    /** Three bytes a joint, seventeen joints a body: across and down in `POSE_STEP`s, confidence. */
    joints: Uint8Array;
    /** By body, `POSE_LOOK_DIMS` apiece: how its moment looks, briefly. Zeros if that is not known. */
    looks: Int8Array;
}

/** One body of an entry, as it was read. */
export const poseJointsOf = ({ joints }: PoseEntry, body: number): BodyJoints =>
    Float32Array.from(
        joints.subarray(body * POSE_JOINTS * 3, (body + 1) * POSE_JOINTS * 3),
        (value, i) => (i % 3 === 2 ? value / 255 : value * POSE_STEP - POSE_MARGIN)
    );

export const decodePoseFile = (mediaId: string, bytes: Uint8Array): PoseEntry => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    if (MAGIC.some((value, index) => bytes[index] !== value) || bytes[4] !== FORMAT) {
        throw new ValidationError("Not a poses file this version can read");
    }

    const count = view.getUint32(HEADER_BYTES, true);
    const atMs = new Int32Array(count);
    const joints = new Uint8Array(count * POSE_JOINTS * 3);
    const looks = new Int8Array(count * POSE_LOOK_DIMS);
    const rest = bytes.subarray(HEADER_BYTES + 4 + count * BODY_BYTES);

    // Written before looks were, by the stage's first version.
    if (rest.length === looks.length) looks.set(new Int8Array(rest));

    for (let body = 0; body < count; body += 1) {
        const at = HEADER_BYTES + 4 + body * BODY_BYTES;

        atMs[body] = view.getInt32(at, true);
        joints.set(bytes.subarray(at + 4, at + BODY_BYTES), body * POSE_JOINTS * 3);
    }

    return { mediaId, aspect: view.getFloat32(8, true), atMs, joints, looks };
};

/**
 * One item's record in `pose/poses.log`: its length, its id, its file as it is, then each body's
 * look (`POSE_LOOK_DIMS`).
 *
 * For the reason `embed/reps.log` exists (§5e): the search needs every item's bodies and must not
 * open eight thousand files for them. The last record of an item wins, and one cut short by a
 * crash is recognized by its length.
 */
export const encodePoseRecord = (
    mediaId: string,
    file: Uint8Array,
    looks: Int8Array
): Uint8Array => {
    const id = new TextEncoder().encode(mediaId);
    const bytes = new Uint8Array(5 + id.length + file.length + looks.length);

    new DataView(bytes.buffer).setUint32(0, bytes.length - 4, true);
    bytes[4] = id.length;
    bytes.set(id, 5);
    bytes.set(file, 5 + id.length);
    bytes.set(
        new Uint8Array(looks.buffer, looks.byteOffset, looks.length),
        5 + id.length + file.length
    );

    return bytes;
};

/** Every complete record, in order, and how many bytes they took: where the next read starts. */
export const decodePoseLog = (bytes: Uint8Array): { records: PoseEntry[]; length: number } => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const records: PoseEntry[] = [];
    let at = 0;

    while (at + 4 <= bytes.length) {
        const body = view.getUint32(at, true);

        if (at + 4 + body > bytes.length) break;

        const idEnd = at + 5 + bytes[at + 4];

        records.push(
            decodePoseFile(
                new TextDecoder().decode(bytes.subarray(at + 5, idEnd)),
                bytes.subarray(idEnd, at + 4 + body)
            )
        );
        at += 4 + body;
    }

    return { records, length: at };
};
