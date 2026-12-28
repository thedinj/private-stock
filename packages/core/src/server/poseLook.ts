import { EMBED_DIMS } from "../embedding.js";
import { POSE_LOOK_DIMS } from "../pose.js";
import { POSE_LOOK_BASIS, POSE_LOOK_SCALES } from "./poseLookBasis.js";

/**
 * A look in 64 numbers instead of 512 (§5e "Same pose"), so that one can be kept in memory for
 * every body and a pose and a look be judged at the same moment.
 *
 * Enough to say which twenty items to read in full, not to order them by.
 */
const basis = (() => {
    const bytes = new Int8Array(Buffer.from(POSE_LOOK_BASIS, "base64"));

    return Float32Array.from(
        bytes,
        (value, i) => value * POSE_LOOK_SCALES[Math.floor(i / EMBED_DIMS)]
    );
})();

/** The look of one moment, briefly: signed bytes, whose direction is what counts. */
export const briefLook = (vector: Float32Array): Int8Array => {
    const values = new Float32Array(POSE_LOOK_DIMS);
    let largest = 0;

    for (let row = 0; row < POSE_LOOK_DIMS; row += 1) {
        for (let i = 0; i < EMBED_DIMS; i += 1) {
            values[row] += basis[row * EMBED_DIMS + i] * vector[i];
        }

        largest = Math.max(largest, Math.abs(values[row]));
    }

    return Int8Array.from(values, (value) => Math.round((value / (largest || 1)) * 127));
};
