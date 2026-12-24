import { open } from "node:fs/promises";

import { getDb } from "./db.js";
import { writeDiagnostic } from "./diagnosticLog.js";
import { runOffThread } from "./readPool.js";
import { read } from "./reads.js";
import type { TablePages } from "./repos/pageRepo.js";

/**
 * Reads the tables every tile is built from back into memory when somebody arrives (§20 "The hot
 * tables stay in memory").
 *
 * On the NAS the same statement took 11 ms warm and 4-8 s cold: one random disk read per row,
 * against a page cache of ~760 MB that video streaming refills all evening. So when somebody
 * turns up after a quiet spell (`markActive`), the pages of these tables are read straight
 * through, ~56 MB in a second or so, and the first screens they open find them in memory.
 *
 * Only then, and no longer every two minutes while they stay: measured over two days, the pages
 * were evicted again within two and a half minutes of a pass in half the passes that found them
 * cold, and two passes in three did -- a second of the disk every two minutes, competing with the
 * video, for a cache playback emptied anyway (2026-12-02). Once somebody is here the slow reads
 * run on reader threads, where a cold page delays one request rather than every one.
 *
 * Cheap only because the file is contiguous since its VACUUM (2026-11-28): a few dozen runs. On
 * the fragmented file it was one seek per page, minutes of them.
 *
 * Where the pages are comes from `dbstat` on a reader thread, which reads them all to say, and
 * holds one of the two readers while it does: 13 s on the first visit of 2026-12-24, with Home
 * waiting for the other. So it is asked only while nobody is here (`keepLayout`), and an arrival
 * reads the runs it already knows with plain file reads, one megabyte at a time: no reader thread
 * held, and never more than one read queued ahead of a video's.
 */

/** The tiles' tables: rows, ratings, tags, and the artifacts covers are found through. */
const HOT_TABLES = ["Media", "UserMedia", "MediaTag", "Tag", "Artifact"] as const;

/** Nobody for this long, and the next sign of somebody is an arrival worth warming for. */
const ARRIVAL_AFTER_MS = 10 * 60_000;

/**
 * How old the layout may grow. Rows added since land at the end of the file, outside its runs, so
 * a day's imports would be a "Recently added" read cold.
 */
const LAYOUT_EVERY_MS = 6 * 60 * 60_000;
/** Nobody for this long before it is found again. Shorter than an arrival's, so one follows it. */
const LAYOUT_QUIET_MS = 5 * 60_000;
const LAYOUT_CHECK_MS = 60_000;
const CHUNK_BYTES = 1024 * 1024;

/** A gap this small is read through rather than skipped: a seek costs more than the pages. */
const BRIDGE_PAGES = 16;

/** Longer than this and the pages had been evicted: worth a line in the log. */
const REPORT_OVER_MS = 250;

interface Layout {
    runs: [offset: number, bytes: number][];
    bytes: number;
    at: number;
}

interface WarmState {
    /** The last sign of anybody: `markActive` calls this at most every half minute. */
    seen: number;
    running: boolean;
    layout: Layout | null;
    keeper?: NodeJS.Timeout;
}

// On `globalThis`: Next bundles this package more than once into one process.
const holder = globalThis as unknown as { privateStockWarmUp?: WarmState };
const state: WarmState = (holder.privateStockWarmUp ??= { seen: 0, running: false, layout: null });

/** Sorted page numbers as byte ranges of the file, small gaps bridged. A test seam. */
export const runsOf = ({ pageSize, pages }: TablePages): [number, number][] => {
    const runs: [number, number][] = [];
    let first = -1;
    let last = -1;

    for (const page of pages) {
        if (first >= 0 && page - last <= BRIDGE_PAGES + 1) {
            last = page;
            continue;
        }

        if (first >= 0) runs.push([(first - 1) * pageSize, (last - first + 1) * pageSize]);

        first = last = page;
    }

    if (first >= 0) runs.push([(first - 1) * pageSize, (last - first + 1) * pageSize]);

    return runs;
};

function* hotPages() {
    return yield* read("pagesOf", HOT_TABLES);
}

const readRuns = async (file: string, runs: Layout["runs"]): Promise<void> => {
    const handle = await open(file, "r");
    const buffer = Buffer.allocUnsafe(CHUNK_BYTES);

    try {
        for (const [offset, bytes] of runs) {
            for (let done = 0; done < bytes; done += CHUNK_BYTES) {
                const length = Math.min(CHUNK_BYTES, bytes - done);
                const { bytesRead } = await handle.read(buffer, 0, length, offset + done);

                if (bytesRead < length) return;
            }
        }
    } finally {
        await handle.close();
    }
};

const layoutNow = async (at: number): Promise<Layout> => {
    const runs = runsOf(await runOffThread(hotPages()));

    return { runs, bytes: runs.reduce((sum, [, bytes]) => sum + bytes, 0), at };
};

/** Whether the layout should be found again now. A test seam. */
export const layoutDue = (layoutAt: number | null, seen: number, now: number): boolean =>
    now - seen >= LAYOUT_QUIET_MS && (layoutAt === null || now - layoutAt >= LAYOUT_EVERY_MS);

const report = (did: string, layout: Layout, ms: number): void => {
    if (ms > REPORT_OVER_MS) {
        writeDiagnostic(
            `[warm] ${did} ${(layout.bytes / 1048576).toFixed(1)} MB in ` +
                `${layout.runs.length} runs, ${ms} ms`
        );
    }
};

/** Never two at once, and never throws: a pass that fails leaves the next read to the disk. */
const pass = (run: () => Promise<void>): void => {
    if (state.running) return;

    state.running = true;

    void run()
        .catch((error: unknown) =>
            console.warn(`[warm] failed: ${error instanceof Error ? error.message : error}`)
        )
        .finally(() => {
            state.running = false;
        });
};

/** Finds the layout again in the quiet, so nobody arriving waits behind it. */
const keepLayout = (): void => {
    if (!layoutDue(state.layout?.at ?? null, state.seen, Date.now())) return;

    pass(async () => {
        const started = Date.now();

        state.layout = await layoutNow(started);
        report("layout of", state.layout, Date.now() - started);
    });
};

/**
 * Somebody is here: read the hot tables through, if they have just arrived.
 *
 * Never awaited. The first arrival after a start has no layout to read by and is left to the
 * disk; the first quiet spell after it finds one.
 */
export const warmHotTables = (): void => {
    const now = Date.now();
    const arriving = now - state.seen >= ARRIVAL_AFTER_MS;
    const { layout } = state;

    state.seen = now;

    if (getDb().name === ":memory:") return;

    state.keeper ??= setInterval(keepLayout, LAYOUT_CHECK_MS).unref();

    if (!arriving || layout === null) return;

    pass(async () => {
        await readRuns(getDb().name, layout.runs);
        report("read", layout, Date.now() - now);
    });
};
