import { appendFile, mkdir, readFile } from "node:fs/promises";
import * as path from "node:path";

import {
    POSE_LOG_REL_PATH,
    POSE_LOOK_DIMS,
    decodePoseFile,
    decodeVectorFile,
    encodePoseRecord,
    findStage,
    poseFileRelPath,
    vectorFileRelPath,
    vectorNear,
    type StageOutcome,
} from "@private-stock/core";
import { briefLook } from "@private-stock/core/server";
import { mediaRepo } from "@private-stock/db";

import { poseInChild } from "../embed/embedder.js";
import { placeDataFile, settledTwin } from "../media/twin.js";
import type { JobRow } from "../queue.js";
import { threadsPerJob } from "../throttle.js";
import { absolute, momentSources } from "./momentSources.js";

/**
 * The `pose` job: the bodies in every moment of an item, and where their joints are (§5e "Same
 * pose").
 *
 * Reads what `embed` reads, in the same model child. Two outputs, as it has: the item's own file,
 * and the same bytes appended to the log the search is loaded from,
 * with how each body's moment looks. The log is written only here,
 * and `pose` runs one job at a time, so it has a single writer.
 */

/** The model this stage's version reads with. Changing it is a version bump (§7b). */
export const POSE_MODEL = "pose-rtmo-m";

/**
 * How each body's moment looks, briefly, from the vectors `embed` left; none for an item it has
 * not been over, which is then matched by pose alone. `embed` comes first in the queue.
 */
const looksOf = async (mediaId: string, bodies: Int32Array): Promise<Int8Array> => {
    const looks = new Int8Array(bodies.length * POSE_LOOK_DIMS);
    let file;

    try {
        file = decodeVectorFile(
            new Uint8Array(await readFile(absolute(vectorFileRelPath(mediaId))))
        );
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return looks;

        throw error;
    }

    const brief = new Map<number, Int8Array>();

    bodies.forEach((atMs, body) => {
        let look = brief.get(atMs);

        if (look === undefined) {
            look = briefLook(vectorNear(file, atMs < 0 ? null : atMs));
            brief.set(atMs, look);
        }

        looks.set(look, body * POSE_LOOK_DIMS);
    });

    return looks;
};

const appendToLog = async (mediaId: string): Promise<void> => {
    const file = new Uint8Array(await readFile(absolute(poseFileRelPath(mediaId))));
    const looks = await looksOf(mediaId, decodePoseFile(mediaId, file).atMs);
    const log = absolute(POSE_LOG_REL_PATH);

    await mkdir(path.dirname(log), { recursive: true });
    await appendFile(log, encodePoseRecord(mediaId, file, looks));
};

export const runPose = async (job: JobRow): Promise<StageOutcome | void> => {
    if (!job.mediaId || !job.fileId) {
        throw new Error("pose job requires both mediaId and fileId");
    }

    const media = mediaRepo.findBasic(job.mediaId);

    if (!media) {
        return "skipped";
    }

    // An identical copy shows the same bodies (§10f), linked as `embed` links its vectors.
    const twin = settledTwin(job.fileId, "pose");

    if (twin?.state === "empty") {
        return "empty";
    }

    if (twin) {
        try {
            await placeDataFile(poseFileRelPath(twin.mediaId), poseFileRelPath(job.mediaId), {
                hardlink: true,
            });
            await appendToLog(job.mediaId);

            return "done";
        } catch {
            // The twin's file is gone or unreadable: read this one from its own sheets.
        }
    }

    const sources = momentSources(job.mediaId, media.kind);

    if (sources.length === 0) {
        return "empty";
    }

    const result = await poseInChild({
        model: POSE_MODEL,
        stageVersion: findStage("pose")!.version,
        threads: threadsPerJob(),
        sources,
        outPath: absolute(poseFileRelPath(job.mediaId)),
    });

    // Read, and nobody in it.
    if (result.bodies === 0) {
        return "empty";
    }

    await appendToLog(job.mediaId);
};
