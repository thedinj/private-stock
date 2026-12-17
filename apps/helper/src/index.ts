import type { DesktopResult } from "@private-stock/core";

import { claim, post } from "./api.js";
import { loadHelperConfig, type HelperConfig } from "./config.js";
import { startEngine, type Engine } from "./engine.js";
import { readItem } from "./read.js";
import { deadlineAfter, sleepFor, sleepIfIdle, waitForTask } from "./schedule.js";

/**
 * The desktop OCR helper (ARCHITECTURE.md §5d "A second reading on the desktop").
 *
 * Started by a Windows scheduled task in the small hours (install-task.ps1). It waits for the
 * machine's own overnight work, asks the library for items, reads each with the GPU reader, posts
 * what it found, and stops at the configured time -- then lets the machine sleep.
 *
 *   pnpm helper                 the nightly run, as the task starts it
 *   pnpm helper --minutes 10    a short run now, for trying it out; never sleeps
 */

const log = (line: string): void => {
    console.log(`${new Date().toISOString()} ${line}`);
};

const argMinutes = (): number | null => {
    const at = process.argv.indexOf("--minutes");
    const value = at >= 0 ? Number(process.argv[at + 1]) : NaN;

    return Number.isFinite(value) && value > 0 ? value : null;
};

/** How long to wait before asking again while the library is in use or paused. */
const BUSY_WAIT_MS = 5 * 60_000;
/** Consecutive failures to reach the library before giving up for the night. */
const MAX_UNREACHABLE = 5;

const main = async (): Promise<void> => {
    const config = loadHelperConfig();
    const minutes = argMinutes();
    const trial = minutes !== null;
    const deadline = trial
        ? new Date(Date.now() + minutes * 60_000)
        : deadlineAfter(new Date(), config.until);

    log(`working until ${deadline.toLocaleString()}`);

    if (!trial && config.waitForTask && !(await waitForTask(config.waitForTask, deadline, log))) {
        log(`"${config.waitForTask}" was still running at the deadline; nothing read tonight`);
    } else {
        await work(config, deadline);
    }

    // However the night ended: the machine was woken for this, and goes back to sleep after it.
    if (!trial && config.sleepAfter) {
        log(await sleepIfIdle());
    }
};

const work = async (config: HelperConfig, deadline: Date): Promise<void> => {
    let engine: Engine | null = null;
    const held: string[] = [];
    let read = 0;
    let unreachable = 0;

    try {
        while (Date.now() < deadline.getTime()) {
            let batch;

            try {
                batch = await claim(config, held);
                unreachable = 0;
            } catch (error) {
                unreachable += 1;
                log(`could not reach the library: ${(error as Error).message}`);

                if (unreachable >= MAX_UNREACHABLE) break;

                await sleepFor(60_000);
                continue;
            }

            if (batch.wait === "off" || batch.wait === "done") {
                log(
                    batch.wait === "off"
                        ? "the library has the desktop reading switched off"
                        : "nothing left to read"
                );
                break;
            }

            if (batch.wait === "busy") {
                log("somebody is using the library, or processing is paused; asking again later");
                await sleepFor(
                    Math.min(BUSY_WAIT_MS, Math.max(0, deadline.getTime() - Date.now()))
                );
                continue;
            }

            engine ??= await startEngine(log);

            for (const item of batch.items) {
                if (Date.now() >= deadline.getTime()) break;

                held.push(item.mediaId);

                let result: DesktopResult;

                try {
                    const reading = await readItem(item, batch.settings, engine);

                    result =
                        reading.kind === "video"
                            ? {
                                  outcome: "read",
                                  mediaId: item.mediaId,
                                  engine: engine.name,
                                  framesRead: reading.framesRead,
                                  findings: reading.findings,
                              }
                            : {
                                  outcome: "read",
                                  mediaId: item.mediaId,
                                  engine: engine.name,
                                  framesRead: reading.framesRead,
                                  observations: reading.observations,
                              };
                } catch (error) {
                    result = {
                        outcome: "failed",
                        mediaId: item.mediaId,
                        detail: (error as Error).message.slice(0, 500),
                    };
                }

                try {
                    await post(config, result);
                    read += 1;
                } catch (error) {
                    // Left in `held`, so it is not handed out again tonight; offered again tomorrow.
                    log(`could not post an item: ${(error as Error).message}`);
                }
            }

            log(`${read} items read so far`);
        }
    } finally {
        engine?.close();
    }

    // Said apart, because "done" alone read as "nothing left" when it was the clock that stopped it.
    log(
        Date.now() >= deadline.getTime()
            ? `out of time: ${read} items read; the rest wait for the next run`
            : `finished: ${read} items read`
    );
};

main().catch((error: unknown) => {
    log(`stopped: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
    process.exitCode = 1;
});
