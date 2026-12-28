import { POSE_JOINTS, POSE_MARGIN, POSE_STEP, type PoseEntry } from "./pose.js";

/**
 * How alike two bodies are held (§5e "Same pose"), as the blind trial judged it.
 *
 * Two readings of the same joints. **Limbs**: which way each of fourteen points, wherever in the
 * picture and however large the body is. **Place**: how near each joint is to the same one, which
 * keeps the framing. Each ranks every body and the two ranks are fused, for the body as it is and
 * for its mirror image, whichever does better.
 */

const LIMBS: readonly (readonly [number, number])[] = [
    [5, 7],
    [7, 9],
    [6, 8],
    [8, 10],
    [11, 13],
    [13, 15],
    [12, 14],
    [14, 16],
    [5, 6],
    [11, 12],
    [5, 11],
    [6, 12],
    [0, 5],
    [0, 6],
];
/** The same joint on the other side. */
const FLIPPED = [0, 2, 1, 4, 3, 6, 5, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15];

const SURE = 0.4;
/** The same line in a stored joint's own steps. */
const SURE_BYTE = Math.floor(SURE * 255);
/** Shorter than this, as a fraction of the picture's height, a limb points nowhere. */
const LIMB_MIN = 0.02;
/** Fewer limbs than this is not a pose to compare. */
const LIMBS_MIN = 6;
/** How much of what was asked for the other body has to show. */
const COVERAGE_MIN = 0.7;
/** What a limb the other body does not show counts as: a poor match, not a missing one. */
const LIMB_UNSEEN = 0.2;
/** How far apart two joints are half forgotten, as a fraction of the picture. */
const PLACE_SCALE = 0.1;
/** How different two pictures' shapes may be, as a log ratio, for places in them to compare. */
const SHAPE_MAX = 0.2;
/** Reciprocal rank fusion's usual constant. */
const RANK_OFFSET = 60;

const limbVector = (joints: Float32Array, aspect: number, limb: number) => {
    const [a, b] = LIMBS[limb];

    if (!(joints[a * 3 + 2] > SURE && joints[b * 3 + 2] > SURE)) return null;

    const x = (joints[b * 3] - joints[a * 3]) * aspect;
    const y = joints[b * 3 + 1] - joints[a * 3 + 1];
    const length = Math.hypot(x, y);

    return length > LIMB_MIN ? { x: x / length, y: y / length } : null;
};

/** Whether enough of a body shows for its pose to be compared at all. */
export const isComparable = (joints: Float32Array, aspect: number): boolean =>
    LIMBS.filter((_, limb) => limbVector(joints, aspect, limb) !== null).length >= LIMBS_MIN;

/** The space a body takes up, as fractions of its picture. */
export const bodyBox = (
    joints: Float32Array
): { x: number; y: number; width: number; height: number } => {
    const xs: number[] = [];
    const ys: number[] = [];

    for (let i = 0; i < joints.length; i += 3) {
        if (joints[i + 2] > SURE) {
            xs.push(joints[i]);
            ys.push(joints[i + 1]);
        }
    }

    const edge = (values: number[], pick: typeof Math.min, by: number): number =>
        Math.min(1, Math.max(0, pick(...values) + by));
    const x = edge(xs, Math.min, -0.03);
    const y = edge(ys, Math.min, -0.03);

    return { x, y, width: edge(xs, Math.max, 0.03) - x, height: edge(ys, Math.max, 0.03) - y };
};

/** A body asked about, ready to be compared: itself, then its mirror image. */
export interface PoseQuestion {
    aspect: number;
    variants: { limbs: Float32Array; joints: Float32Array }[];
}

export const askPose = (joints: Float32Array, aspect: number): PoseQuestion => {
    const mirrored = new Float32Array(joints.length);

    FLIPPED.forEach((from, to) => {
        mirrored[to * 3] = 1 - joints[from * 3];
        mirrored[to * 3 + 1] = joints[from * 3 + 1];
        mirrored[to * 3 + 2] = joints[from * 3 + 2];
    });

    return {
        aspect,
        variants: [joints, mirrored].map((own) => ({
            joints: own,
            // Neither way is a limb not asked about.
            limbs: Float32Array.from(
                LIMBS.flatMap((_, limb) => {
                    const vector = limbVector(own, aspect, limb);

                    return vector === null ? [0, 0] : [vector.x, vector.y];
                })
            ),
        })),
    };
};

// `exp(-t)` for t up to 8, past which it is nothing: worked out seventeen times a body otherwise.
const NEAR_STEPS = 64;
const NEAR = Float32Array.from({ length: 8 * NEAR_STEPS + 1 }, (_, i) => Math.exp(-i / NEAR_STEPS));

/** Every body's two scores against each variant: -1 where there is nothing to compare. */
export interface PoseScores {
    /** By variant, by body. */
    limbs: Float32Array[];
    places: Float32Array[];
}

export const emptyPoseScores = (question: PoseQuestion, bodies: number): PoseScores => ({
    limbs: question.variants.map(() => new Float32Array(bodies)),
    places: question.variants.map(() => new Float32Array(bodies)),
});

/** Score one item's bodies, whose first is at `start` of the whole. */
export const scorePoses = (
    question: PoseQuestion,
    entry: PoseEntry,
    start: number,
    scores: PoseScores
): void => {
    const { joints, aspect } = entry;
    const across = aspect * POSE_STEP;
    const alike = Math.abs(Math.log(aspect / question.aspect)) <= SHAPE_MAX;
    const wide = Math.max(question.aspect, 1);
    // Joints apart in stored steps, squared, to the table's.
    const toNear = (POSE_STEP / wide / PLACE_SCALE) ** 2 * NEAR_STEPS;
    const squash = question.aspect * question.aspect;

    question.variants.forEach((variant, v) => {
        const asked: number[] = [];
        const near: number[] = [];

        for (let limb = 0; limb < LIMBS.length; limb += 1) {
            if (variant.limbs[limb * 2] !== 0 || variant.limbs[limb * 2 + 1] !== 0) {
                asked.push(limb);
            }
        }
        for (let joint = 0; joint < POSE_JOINTS; joint += 1) {
            if (variant.joints[joint * 3 + 2] > SURE) near.push(joint);
        }

        // The question's joints in stored steps, so a stored joint is compared as it lies.
        const at = Float32Array.from(variant.joints, (value, i) =>
            i % 3 === 2 ? value : (value + POSE_MARGIN) / POSE_STEP
        );

        for (let body = 0; body < entry.atMs.length; body += 1) {
            const own = body * POSE_JOINTS * 3;
            let sum = 0;
            let seen = 0;

            for (let i = 0; i < asked.length; i += 1) {
                const limb = asked[i];
                const a = own + LIMBS[limb][0] * 3;
                const b = own + LIMBS[limb][1] * 3;

                if (joints[a + 2] > SURE_BYTE && joints[b + 2] > SURE_BYTE) {
                    const x = (joints[b] - joints[a]) * across;
                    const y = (joints[b + 1] - joints[a + 1]) * POSE_STEP;
                    const length = Math.sqrt(x * x + y * y);

                    if (length > LIMB_MIN) {
                        sum +=
                            (x * variant.limbs[limb * 2] + y * variant.limbs[limb * 2 + 1]) /
                            length;
                        seen += 1;
                    }
                }
            }

            scores.limbs[v][start + body] =
                asked.length > 0 && seen >= COVERAGE_MIN * asked.length
                    ? (sum + (asked.length - seen) * LIMB_UNSEEN) / asked.length
                    : -1;

            let closeness = 0;

            if (alike) {
                for (let i = 0; i < near.length; i += 1) {
                    const joint = own + near[i] * 3;

                    if (joints[joint + 2] > SURE_BYTE) {
                        const x = joints[joint] - at[near[i] * 3];
                        const y = joints[joint + 1] - at[near[i] * 3 + 1];
                        const apart = (x * x * squash + y * y) * toNear;

                        if (apart < NEAR.length) closeness += NEAR[apart | 0];
                    }
                }
            }

            scores.places[v][start + body] =
                alike && near.length > 0 ? closeness / near.length : -1;
        }
    });
};

const BUCKETS = 1 << 18;
const bucketOf = (score: number): number =>
    Math.min(BUCKETS - 1, Math.floor(((score + 1) / 2) * BUCKETS));

/**
 * The two readings as one score a body, higher the better; -1 for one neither can compare.
 *
 * By rank, since a limb's agreement and a joint's nearness are not in the same units. Ranks are
 * counted in fine buckets, not sorted: half a million bodies four times over would hold a request
 * up for most of a second.
 */
export const fusePoseScores = ({ limbs, places }: PoseScores): Float32Array => {
    const fused = limbs.map((variant) => new Float32Array(variant.length));

    for (const reading of [limbs, places]) {
        const above = new Uint32Array(BUCKETS + 1);

        for (const scores of reading) {
            for (let i = 0; i < scores.length; i += 1) {
                if (scores[i] > -1) above[bucketOf(scores[i])] += 1;
            }
        }
        for (let bucket = BUCKETS - 1; bucket >= 0; bucket -= 1) above[bucket] += above[bucket + 1];

        reading.forEach((scores, v) => {
            for (let i = 0; i < scores.length; i += 1) {
                if (scores[i] > -1) {
                    fused[v][i] += 1 / (RANK_OFFSET + above[bucketOf(scores[i]) + 1]);
                }
            }
        });
    }

    const best = new Float32Array(fused[0]?.length ?? 0).fill(-1);

    for (const variant of fused) {
        for (let i = 0; i < best.length; i += 1) {
            if (variant[i] > 0 && variant[i] > best[i]) best[i] = variant[i];
        }
    }

    return best;
};
