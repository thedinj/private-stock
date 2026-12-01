import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
    holdShared,
    holdWithBackground,
    isYielding,
    pausableTimeout,
    promotedToRequested,
    requestedJob,
    setYielding,
    waitWhileYielding,
} from "./activity.js";
import { runAsBackground } from "./throttle.js";

/**
 * Out of the way while somebody is using the site (§7c).
 *
 * What is worth pinning: a requested job is never held up by any of it, a background child's
 * time limit does not run while it is frozen, and the model child -- which serves both -- runs
 * whenever a request needs it.
 */

/** A child that records the signals it was sent. */
const fakeChild = (): ChildProcess & { signals: string[] } => {
    const child = new EventEmitter() as ChildProcess & { signals: string[] };

    child.signals = [];
    Object.assign(child, { exitCode: null, signalCode: null });
    child.kill = ((signal: string) => {
        child.signals.push(signal);

        return true;
    }) as ChildProcess["kill"];

    return child;
};

const posix = process.platform !== "win32";

afterEach(() => {
    setYielding(false);
    vi.useRealTimers();
});

describe("freezing", () => {
    it.runIf(posix)(
        "stops and resumes a background child, and leaves a requested one alone",
        () => {
            const background = fakeChild();
            const requested = fakeChild();

            runAsBackground(true, () => holdWithBackground(background));
            runAsBackground(false, () => holdWithBackground(requested));

            setYielding(true);
            setYielding(false);

            expect(background.signals).toEqual(["SIGSTOP", "SIGCONT"]);
            expect(requested.signals).toEqual([]);
        }
    );

    it.runIf(posix)("freezes a child spawned while already yielding", () => {
        setYielding(true);
        const late = fakeChild();

        runAsBackground(true, () => holdWithBackground(late));

        expect(late.signals).toEqual(["SIGSTOP"]);
    });

    it.runIf(posix)("runs the shared model child whenever requested work is in flight", () => {
        const model = fakeChild();
        holdShared(model);

        setYielding(true);
        requestedJob(1);
        requestedJob(-1);
        setYielding(false);

        expect(model.signals).toEqual(["SIGSTOP", "SIGCONT", "SIGSTOP", "SIGCONT"]);
    });

    it("lets a background loop through only once nobody is here, and a requested one at once", async () => {
        setYielding(true);
        expect(isYielding()).toBe(true);

        let backgroundDone = false;
        const background = runAsBackground(true, () =>
            waitWhileYielding().then(() => {
                backgroundDone = true;
            })
        );
        await runAsBackground(false, () => waitWhileYielding());
        await Promise.resolve();

        expect(backgroundDone).toBe(false);

        setYielding(false);
        await background;

        expect(backgroundDone).toBe(true);
    });

    it("lets a waiting background loop go once it is asked for, and only that one", async () => {
        setYielding(true);

        const asked = { background: true };
        let askedDone = false;
        let otherDone = false;
        const askedFor = runAsBackground(asked, () =>
            waitWhileYielding().then(() => {
                askedDone = true;
            })
        );
        const other = runAsBackground(true, () =>
            waitWhileYielding().then(() => {
                otherDone = true;
            })
        );

        asked.background = false;
        promotedToRequested();
        await askedFor;
        await Promise.resolve();

        expect([askedDone, otherDone]).toEqual([true, false]);

        setYielding(false);
        await other;
        requestedJob(-1);

        expect(otherDone).toBe(true);
    });
});

describe("pausableTimeout", () => {
    it("does not count time spent frozen", () => {
        vi.useFakeTimers();
        const expired = vi.fn();

        runAsBackground(true, () => pausableTimeout(1_000, expired));

        vi.advanceTimersByTime(600);
        setYielding(true);
        vi.advanceTimersByTime(60_000);
        expect(expired).not.toHaveBeenCalled();

        setYielding(false);
        vi.advanceTimersByTime(399);
        expect(expired).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(expired).toHaveBeenCalledOnce();
    });

    it("is a plain timer for requested work", () => {
        vi.useFakeTimers();
        const expired = vi.fn();

        runAsBackground(false, () => pausableTimeout(1_000, expired));
        setYielding(true);
        vi.advanceTimersByTime(1_000);

        expect(expired).toHaveBeenCalledOnce();
    });

    it("can be cancelled", () => {
        vi.useFakeTimers();
        const expired = vi.fn();

        const cancel = runAsBackground(true, () => pausableTimeout(1_000, expired));
        cancel();
        vi.advanceTimersByTime(5_000);

        expect(expired).not.toHaveBeenCalled();
    });
});
