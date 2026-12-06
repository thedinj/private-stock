import { NotFoundError, type StageState } from "@private-stock/core";
import { libraryFilePath } from "@private-stock/core/server";
import { changeLogRepo, db, mediaFileRepo, mediaRepo, mediaRootRepo } from "@private-stock/db";

import { readTiming } from "../media/probe.js";
import type { JobRow } from "../queue.js";

/**
 * The `timing` job: the exact frame rate, variable-rate flag and start timecode of an item
 * probed before they were recorded (§14d "Editor export"), and since version 2 the upright
 * frame size of one probed before the rotation was read (§14h).
 *
 * Its own stage rather than a probe version bump for the reason `metadata` is: a re-probe
 * chains a cover, a hash and a transcode check behind itself, and this reads one header and
 * chains nothing. New items never reach it -- the probe records it done.
 */
export const runTiming = async (job: JobRow): Promise<StageState> => {
    if (!job.fileId || !job.mediaId) {
        throw new Error("timing job requires both fileId and mediaId");
    }

    const file = mediaFileRepo.findById(job.fileId);

    if (!file) {
        return "empty";
    }

    const root = mediaRootRepo.findById(file.rootId);

    if (!root) {
        throw new NotFoundError(`Root ${file.rootId} no longer exists`);
    }

    const timing = await readTiming(libraryFilePath(root.path, file.relPath));

    db.transaction(() => {
        mediaRepo.applyTiming(job.mediaId!, timing);

        // Version 2's sweep: upright phone video stored as landscape turns the right way up,
        // and its tile is told, since the shape it is drawn in has changed (§13b). A header
        // with no frame size says nothing about it, and the probe's figures stand.
        if (
            timing.width !== null &&
            timing.height !== null &&
            mediaRepo.applyUprightSize(job.mediaId!, timing)
        ) {
            changeLogRepo.record({
                entity: "media",
                entityId: job.mediaId!,
                rootId: file.rootId,
                op: "update",
                detail: "probe",
            });
        }
    })();

    // No rate is a file with no real video stream; there is nothing for an editor here.
    return timing.fpsNum === null ? "empty" : "done";
};
