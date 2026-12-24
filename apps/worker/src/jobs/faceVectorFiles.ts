import { readFile } from "node:fs/promises";
import * as path from "node:path";

import {
    addedFaceRelPath,
    assertSafeRelativePath,
    decodeVectorFile,
    dequantize,
    faceFileRelPath,
    normaliseVector,
    type Quantized,
} from "@private-stock/core";
import { loadConfig } from "@private-stock/core/server";

/** InsightFace's large set, chosen by the bake-off (§5f). Changing either is a version bump. */
export const FACE_DETECTOR = "face-det-scrfd-10g";
export const FACE_RECOGNISER = "face-rec-arcface-r50";

/** A file under the data directory, by its path relative to it. */
export const dataFile = (relPath: string): string =>
    path.resolve(loadConfig().dataDir, assertSafeRelativePath(relPath));

/**
 * An item's face vectors, by `vectorIndex`, as stored -- a byte a dimension; null when its file
 * cannot be read (§5f). Its `added` faces, which somebody added from a frame (§5f "A face the scan
 * missed"), are read from files of their own and set at their own indexes, a null filling any index
 * nothing could be read for; one made by another model is left out, as it compares with nothing. What the references job keeps between runs: a whole library's faces are
 * some 40 MB this way, four times that unpacked.
 */
export const readStoredFaces = async (
    mediaId: string,
    added: readonly { id: string; vectorIndex: number }[] = []
): Promise<(Quantized | null)[] | null> => {
    let stored: (Quantized | null)[] | null;

    try {
        stored = decodeVectorFile(
            new Uint8Array(await readFile(dataFile(faceFileRelPath(mediaId))))
        ).vectors.map((entry) => entry.vector);
    } catch {
        stored = null;
    }

    for (const face of added) {
        try {
            const file = decodeVectorFile(
                new Uint8Array(await readFile(dataFile(addedFaceRelPath(face.id, "vec"))))
            );

            if (file.model !== FACE_RECOGNISER || !file.vectors[0]) continue;

            stored ??= [];
            while (stored.length < face.vectorIndex) stored.push(null);
            stored[face.vectorIndex] = file.vectors[0].vector;
        } catch {
            // Its file has gone: the tag and its confirmation stand, and it compares with nothing.
        }
    }

    return stored;
};

/** A stored face vector unpacked to unit length: what every comparison of faces is made with. */
export const unitFace = (stored: Quantized): Float32Array => normaliseVector(dequantize(stored));
