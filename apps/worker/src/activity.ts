import type { ChildProcess } from "node:child_process";

import { holdsUntil } from "@private-stock/core";
import { lastActiveAt, loadConfig } from "@private-stock/core/server";

import { isBackground, runAnywayUntil } from "./throttle.js";

/**
 * Out of the way while somebody is using the site (§7c).
 *
 * The web touches a file whenever somebody is here (`activityFile`); while its time is newer than
 * `activeWindowMs()` (ten minutes in production), this process is **yielding**:
 *
 * - the claim loop takes no automatic work (index.ts, beside the pause and the startup grace);
 * - background children already running -- ffmpeg, tesseract, the model child -- are frozen with
 *   `SIGSTOP` and resumed with `SIGCONT`, so a long encode costs nothing until it is let go;
 * - in-process loops of background jobs wait at their next `breathe` (`waitWhileYielding`);
 * - time limits on frozen children stop counting (`pausableTimeout`), or a long stop would
 *   look like a hung ffmpeg and fail the job.
 *
 * Requested work -- somebody pressed a button and is waiting -- does none of this: it is claimed,
 * spawned and timed as before. Heartbeats carry on, so a frozen job's claim is never reclaimed.
 *
 * POSIX only. On the Windows dev box the signals do not exist; children run on, and the claim
 * gate alone applies.
 */

const CHECK_EVERY_MS = 1_000;

let checkedAt = 0;
let lastSeen: number | null = null;

/** When somebody was last here, read at most once a second. */
const lastActive = (now: number): number | null => {
    if (now - checkedAt >= CHECK_EVERY_MS) {
        checkedAt = now;
        lastSeen = lastActiveAt(loadConfig());
    }

    return lastSeen;
};

/**
 * Whether background work should stand aside right now: somebody is here, and no admin has said
 * to run anyway (§7c "Run while I'm here"). Quiet hours are the throttle's business and still
 * apply either way, so the heavy model work keeps waiting for the night.
 */
export const somebodyHere = (now = Date.now()): boolean =>
    holdsUntil(lastActive(now), runAnywayUntil(), now) !== null;

// --- Freezing --------------------------------------------------------------------------------

const CAN_SIGNAL = process.platform !== "win32";

/** Background children that freeze with the rest. */
const held = new Set<ChildProcess>();
/** Children serving requested and background work alike: frozen only while nothing requested runs. */
const shared = new Set<ChildProcess>();

let frozen = false;
let requestedRunning = 0;
const thawWaiters: Array<() => void> = [];
const timers = new Set<PausableTimer>();

const signal = (child: ChildProcess, name: "SIGSTOP" | "SIGCONT"): void => {
    if (!CAN_SIGNAL || child.exitCode !== null || child.signalCode !== null) return;

    try {
        child.kill(name);
    } catch {
        // Gone between the check and the signal.
    }
};

const sharedShouldFreeze = (): boolean => frozen && requestedRunning === 0;

/**
 * A child of the job on this async stack, frozen with the rest if the job is background work.
 * Called by `bePolite`, which every spawn in the worker goes through.
 */
export const holdWithBackground = (child: ChildProcess): void => {
    if (!isBackground()) return;

    held.add(child);
    child.once("exit", () => held.delete(child));

    if (frozen) signal(child, "SIGSTOP");
};

/** A long-lived child that serves job after job, whoever asked (the model child, §5e). */
export const holdShared = (child: ChildProcess): void => {
    shared.add(child);
    child.once("exit", () => shared.delete(child));

    if (sharedShouldFreeze()) signal(child, "SIGSTOP");
};

/** Requested work started or finished: a shared child must run while any is in flight. */
export const requestedJob = (delta: 1 | -1): void => {
    const before = sharedShouldFreeze();

    requestedRunning = Math.max(0, requestedRunning + delta);

    const after = sharedShouldFreeze();

    if (before !== after) {
        for (const child of shared) signal(child, after ? "SIGSTOP" : "SIGCONT");
    }
};

/** Freeze or thaw everything background. Idempotent; called by the claim loop on each pass. */
export const setYielding = (yielding: boolean): void => {
    if (yielding === frozen) return;

    const sharedBefore = sharedShouldFreeze();

    frozen = yielding;

    for (const child of held) signal(child, yielding ? "SIGSTOP" : "SIGCONT");

    if (sharedBefore !== sharedShouldFreeze()) {
        for (const child of shared) signal(child, yielding ? "SIGSTOP" : "SIGCONT");
    }

    for (const timer of timers) {
        if (yielding) timer.pause();
        else timer.resume();
    }

    if (!yielding) {
        for (const wake of thawWaiters.splice(0)) wake();
    }
};

/** Whether background work is frozen right now. */
export const isYielding = (): boolean => frozen;

/**
 * For a background job's in-process loop, at a point where it holds nothing: returns at once
 * when work may run, or when the job was asked for, and otherwise when somebody has gone --
 * or when the job is asked for while it waits (`promotedToRequested`).
 */
export const waitWhileYielding = async (): Promise<void> => {
    while (frozen && isBackground()) {
        await new Promise<void>((resolve) => thawWaiters.push(resolve));
    }
};

/**
 * A running background job has just been asked for (§7c): it counts as requested work from now
 * on, and if it is waiting at a `breathe` it goes on. Every waiter is woken and each looks again
 * at its own job, so the others go back to waiting.
 *
 * Only the in-process loop is let go. A child the job spawned before it was asked for stays held
 * with the background -- nothing that can be asked for while running spawns one.
 */
export const promotedToRequested = (): void => {
    requestedJob(1);

    for (const wake of thawWaiters.splice(0)) wake();
};

// --- Time limits that stop while frozen ------------------------------------------------------

interface PausableTimer {
    pause: () => void;
    resume: () => void;
}

/**
 * `setTimeout` for a child's time limit, which does not count time spent frozen -- but only for
 * background work, since a requested job's child is never frozen. Returns the cancel.
 */
export const pausableTimeout = (ms: number, onExpire: () => void): (() => void) => {
    if (!isBackground()) {
        const timer = setTimeout(onExpire, ms);

        return () => clearTimeout(timer);
    }

    let remaining = ms;
    let startedAt = Date.now();
    let handle: NodeJS.Timeout | null = null;

    const fire = (): void => {
        timers.delete(timer);
        onExpire();
    };

    const timer: PausableTimer = {
        pause: () => {
            if (handle === null) return;
            clearTimeout(handle);
            handle = null;
            remaining = Math.max(0, remaining - (Date.now() - startedAt));
        },
        resume: () => {
            if (handle !== null) return;
            startedAt = Date.now();
            handle = setTimeout(fire, remaining);
        },
    };

    timers.add(timer);

    if (!frozen) timer.resume();

    return () => {
        if (handle !== null) clearTimeout(handle);
        handle = null;
        timers.delete(timer);
    };
};
