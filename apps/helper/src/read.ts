import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { promisify } from "node:util";

import {
    runReadPlan,
    type DesktopItem,
    type OcrSettings,
    type ReconciledText,
    type TextObservation,
} from "@private-stock/core";
import { FRAME_TIMEOUT_MS, frameArgs, resolveFfmpeg } from "@private-stock/core/server";

import type { Engine, EngineLine } from "./engine.js";

/**
 * Reading one item (§5d "A second reading on the desktop").
 *
 * A video goes through `runReadPlan`, the driver the `ocr` job reads with: the same probe, burst
 * and sweep, the same early exits, the same floors, with this engine answering for Tesseract. So
 * the helper reads what the job would have read, and stores by the same rules -- by construction,
 * not by a second implementation kept in step.
 *
 * Frames are cut from the original over the network, one seek each, in colour: the GPU reader
 * needs none of Tesseract's greyscale and contrast stretch. 1920 wide at most, never enlarged --
 * what the bake-off measured.
 */

const run = promisify(execFile);
const FRAME_WIDTH = 1920;

export type ItemReading =
    | { kind: "video"; findings: ReconciledText[]; framesRead: number }
    | { kind: "image"; observations: EngineLine[]; framesRead: number };

const cut = async (
    ffmpeg: string,
    source: string,
    output: string,
    atMs: number | undefined
): Promise<boolean> => {
    try {
        await run(ffmpeg, frameArgs(source, output, { atMs, width: FRAME_WIDTH, quality: 95 }), {
            timeout: FRAME_TIMEOUT_MS,
            windowsHide: true,
        });
        return true;
    } catch {
        // A seek past the end or a damaged region: skipped, as the job skips it.
        return false;
    }
};

export const readItem = async (
    item: DesktopItem,
    settings: OcrSettings,
    engine: Engine
): Promise<ItemReading> => {
    const ffmpeg = await resolveFfmpeg();
    const workDir = await mkdtemp(path.join(tmpdir(), "ps-helper-"));

    try {
        if (item.kind === "image") {
            const frame = path.join(workDir, "still.webp");

            if (!(await cut(ffmpeg, item.path, frame, undefined))) {
                throw new Error("The picture could not be read");
            }

            const [lines] = await engine.read([frame]);

            return { kind: "image", observations: lines ?? [], framesRead: 1 };
        }

        const { worth, framesRead } = await runReadPlan(
            item.durationMs,
            settings,
            async (positions) => {
                const taken: { atMs: number; path: string }[] = [];

                for (const atMs of positions) {
                    const frame = path.join(workDir, `f${atMs}.webp`);

                    if (await cut(ffmpeg, item.path, frame, atMs)) {
                        taken.push({ atMs, path: frame });
                    }
                }

                const results = await engine.read(taken.map((frame) => frame.path));
                const observations: TextObservation[] = taken.flatMap((frame, index) =>
                    (results[index] ?? []).map((line) => ({ ...line, atMs: frame.atMs }))
                );

                await Promise.all(taken.map((frame) => rm(frame.path, { force: true })));

                return { observations, framesRead: taken.length };
            }
        );

        if (framesRead === 0) {
            throw new Error("No frame of the video could be read");
        }

        return { kind: "video", findings: worth, framesRead };
    } finally {
        await rm(workDir, { recursive: true, force: true });
    }
};
