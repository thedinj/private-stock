import { rm, stat } from "node:fs/promises";
import * as path from "node:path";

import {
    AUTO_PICTURE_MIN_SCORE,
    PRINT_MIN_FACE,
    SETTING_KEYS,
    STILL_WIDTH,
    assertSafeRelativePath,
    planPrintPool,
    printFrameRelPath,
    type PrintFrameKind,
    type PrintsProgress,
} from "@private-stock/core";
import { loadConfig } from "@private-stock/core/server";
import { db, printFrameRepo, settingRepo } from "@private-stock/db";

import { breathe } from "../eventLoop.js";
import { extractFrame } from "../media/frames.js";
import { resolveSource } from "../media/sourcePath.js";
import { seenAt } from "../media/tagPicture.js";
import { enqueue } from "../queue.js";

/**
 * The `tagPrints` job: frames read ahead for tags' pages (§6 "Prints are read ahead").
 *
 * Every clip's opening, then a few confirmed faces of each performer (`planPrintPool`), each read
 * from its original once. A run with nothing owed is a query a performer.
 *
 * **A run stops after `FRAMES_PER_RUN`** and the next is queued as it ends (`tagPrintsOwed`), behind
 * whatever else is waiting. The first fill is hours of reading, and on the NAS there is one CPU-bound
 * slot: a single run would hold it, and every cover and preview of a new file, until it was done.
 *
 * What is owed is worked out before anything is read, so Processing can show how far it has got
 * (§13c). The job stores the count as it goes: counting it for each poll would be a query a performer.
 */

const FRAMES_PER_RUN = 150;

/** Whether the last run stopped with more to read. */
let owed = false;

export const tagPrintsOwed = (): boolean => owed;

export const enqueueTagPrints = (): void => {
    enqueue(db, { kind: "tagPrints", priority: 215 });
};

const absolute = (relPath: string): string =>
    path.resolve(loadConfig().dataDir, assertSafeRelativePath(relPath));

/** The row first, then the file: a row never names a file that has gone. */
const letGo = async (
    mediaId: string,
    kind: PrintFrameKind,
    foundAtMs: number,
    relPath: string | null
): Promise<void> => {
    printFrameRepo.remove({ mediaId, kind, foundAtMs });

    if (relPath) await rm(absolute(relPath), { force: true });
};

/**
 * Reads one moment and keeps it. One that cannot be read is remembered as such; one whose original
 * is not there (`away`, a library that is not connected) is left for a later run.
 */
const readMoment = async (
    kind: PrintFrameKind,
    moment: printFrameRepo.PrintMoment
): Promise<"ready" | "failed" | "away"> => {
    const original = resolveSource(moment.fileId);

    if (!original || !(await stat(original.absolutePath).catch(() => null))) return "away";

    const { mediaId, atMs: foundAtMs, size, mtime } = moment;
    const relPath = printFrameRelPath(mediaId, kind, foundAtMs);
    const atMs = Math.round(kind === "face" ? await seenAt(moment) : foundAtMs);
    let read = true;

    try {
        await extractFrame(original.absolutePath, absolute(relPath), { atMs, width: STILL_WIDTH });
        // ffmpeg past the end of a file writes nothing and calls it success.
        read = (await stat(absolute(relPath)).catch(() => null)) !== null;
    } catch (error) {
        read = false;
        console.warn(
            `No print of ${mediaId} at ${foundAtMs}ms: ${
                error instanceof Error ? error.message : String(error)
            }`
        );
    }

    printFrameRepo.upsert({
        mediaId,
        kind,
        foundAtMs,
        atMs,
        relPath: read ? relPath : null,
        size,
        mtime,
    });

    return read ? "ready" : "failed";
};

/** What each performer still needs, for those with a face worth printing. */
const planPools = async () => {
    const plans = [];
    let since = Date.now();

    for (const tagId of printFrameRepo.performersWithFaces()) {
        const faces = printFrameRepo
            .facesFor(tagId, AUTO_PICTURE_MIN_SCORE, PRINT_MIN_FACE)
            .map((face) => ({ ...face, loved: face.loved === 1 }));

        if (faces.length > 0) plans.push(planPrintPool(tagId, faces, Date.now(), Math.random));
        since = await breathe(since);
    }

    return plans;
};

export const runTagPrints = async (): Promise<void> => {
    let since = Date.now();
    let tried = 0;
    let ready = 0;

    owed = false;

    for (const row of printFrameRepo.stale()) {
        await letGo(row.mediaId, row.kind, row.foundAtMs, row.relPath);
        since = await breathe(since);
    }

    const clips = printFrameRepo.clipsOwed();
    const plans = await planPools();
    const progress: PrintsProgress = {
        performers: plans.length,
        // A full pool swapping one face is ready all along.
        ready: plans.filter(({ add, drop }) => add.length === 0 || drop.length > 0).length,
        away: 0,
        clips: clips.length,
    };
    const report = (): void => settingRepo.set(SETTING_KEYS.printsProgress, progress);

    report();

    for (const clip of clips) {
        if (tried >= FRAMES_PER_RUN) {
            owed = true;
            break;
        }

        const result = await readMoment("clip", clip);

        if (result !== "away") tried += 1;
        if (result === "ready") ready += 1;
        progress.clips -= 1;
        report();
        since = await breathe(since);
    }

    for (const { add, drop } of owed ? [] : plans) {
        if (add.length === 0) continue;

        if (tried >= FRAMES_PER_RUN) {
            owed = true;
            break;
        }

        let added = 0;
        let away = false;

        for (const face of add) {
            const result = await readMoment("face", face);

            if (result === "away") away = true;
            else tried += 1;
            if (result === "ready") added += 1;
            since = await breathe(since);
        }

        ready += added;

        if (drop.length === 0) {
            progress[away ? "away" : "ready"] += 1;
            report();
        }

        // The old one goes only once there is a new one to show in its place.
        for (const face of added > 0 ? drop : []) {
            await letGo(
                face.mediaId,
                "face",
                face.atMs,
                printFrameRelPath(face.mediaId, "face", face.atMs)
            );
        }

        since = await breathe(since);
    }

    if (ready > 0) {
        console.log(`Prints read ahead: ${ready} frame(s)${owed ? ", more to come" : ""}`);
    }
};
