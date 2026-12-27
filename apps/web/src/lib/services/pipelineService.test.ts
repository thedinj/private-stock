import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PROCESSING_POLL_MS } from "@private-stock/core";

import type { AuthContext } from "../auth/withAuth";

/**
 * The processing view's cache (§13c, §20).
 *
 * The answer costs the whole library's aggregates when cold, and the page asking for it polls.
 * What has to hold is the other side of that saving: a cached answer never hides progress for
 * longer than the client's poll would, an idle answer never survives work starting, and
 * anything this process does to the numbers is seen on the next ask.
 */

let reads = 0;
let liveJobs = 0;
let scanning = false;
let pending = 0;
let offThread = 0;
let settings: Record<string, unknown> = {};

const printsJob = () => (pending > 0 ? [{ kind: "tagPrints", pending, claimed: 0 }] : []);

vi.mock("@private-stock/db", () => {
    const scanRepo = {
        currentRun: () => undefined,
        isAnyRunning: () => scanning,
    };
    const jobRepo = {
        anyLive: () => liveJobs > 0,
        queueSummary: () => {
            reads += 1;

            return { pending, claimed: 0, failed: 0, workerAlive: false, byKind: printsJob() };
        },
    };
    const mediaRepo = {
        countProcessable: () => ({ image: 0, video: 0, probedImage: 0, probedVideo: 0 }),
    };
    const stageRepo = { summary: () => [] };

    // The status is a read plan: each `read` it yields is answered by the repo mock it names.
    const named: Record<string, () => unknown> = {
        currentScanRun: scanRepo.currentRun,
        queueSummary: jobRepo.queueSummary,
        countProcessable: mediaRepo.countProcessable,
        stageSummary: stageRepo.summary,
    };
    type Request = { name: string; args: unknown[] };
    const runNow = <T>(plan: Generator<Request, T, unknown>): T => {
        let step = plan.next();

        while (!step.done) step = plan.next(named[step.value.name]());

        return step.value;
    };

    return {
        read: function* (name: string, ...args: unknown[]): Generator<unknown, unknown, unknown> {
            return yield { name, args };
        },
        runOffThread: async <T>(plan: Generator<Request, T, unknown>) => {
            offThread += 1;

            return runNow(plan);
        },
        scanRepo,
        jobRepo,
        settingRepo: { get: <T>(key: string, fallback: T) => (settings[key] as T) ?? fallback },
        mediaRootRepo: { findById: () => undefined },
    };
});

const { clearProcessingCache, getProcessingStatus } = await import("./pipelineService");

const admin: AuthContext = {
    userId: "u1",
    email: "a@example.test",
    displayName: "Admin",
    scopes: ["admin"],
    accessibleRootIds: ["r1"],
    domain: "cellar",
    tokenEpoch: 0,
};

beforeEach(() => {
    vi.useFakeTimers();
    reads = 0;
    liveJobs = 0;
    scanning = false;
    pending = 0;
    offThread = 0;
    settings = {};
    clearProcessingCache();
});

afterEach(() => {
    vi.useRealTimers();
});

describe("getProcessingStatus", () => {
    it("reads on a reader thread, never the web's own", async () => {
        await getProcessingStatus(admin);

        expect(offThread).toBe(1);
    });

    it("says how far tags' pages have been read ahead, once the job has counted", async () => {
        expect((await getProcessingStatus(admin)).prints).toBeNull();

        settings["prints.progress"] = { performers: 984, ready: 812, away: 2, clips: 0 };
        pending = 1;
        clearProcessingCache();

        expect((await getProcessingStatus(admin)).prints).toEqual({
            ...{ performers: 984, ready: 812, away: 2, clips: 0 },
            queued: 1,
        });
    });

    it("does not keep an answer read before a change it raced", async () => {
        const answer = getProcessingStatus(admin);

        clearProcessingCache();
        await answer;
        await getProcessingStatus(admin);

        expect(reads).toBe(2);
    });

    it("reuses an idle answer for a minute", async () => {
        await getProcessingStatus(admin);
        vi.advanceTimersByTime(59_000);
        await getProcessingStatus(admin);

        expect(reads).toBe(1);

        vi.advanceTimersByTime(2_000);
        await getProcessingStatus(admin);

        expect(reads).toBe(2);
    });

    it("recomputes an idle answer as soon as work has started", async () => {
        await getProcessingStatus(admin);

        liveJobs = 3;
        pending = 3;

        expect((await getProcessingStatus(admin)).queue.pending).toBe(3);
        expect(reads).toBe(2);
    });

    it("notices a scan starting on an idle library", async () => {
        await getProcessingStatus(admin);
        scanning = true;
        await getProcessingStatus(admin);

        expect(reads).toBe(2);
    });

    it("never hides a busy answer for longer than one poll", async () => {
        liveJobs = 1;
        pending = 1;
        await getProcessingStatus(admin);
        await getProcessingStatus(admin);

        expect(reads).toBe(1);

        vi.advanceTimersByTime(PROCESSING_POLL_MS);
        await getProcessingStatus(admin);

        expect(reads).toBe(2);
    });

    it("is cleared by anything this process changes", async () => {
        await getProcessingStatus(admin);
        clearProcessingCache();
        await getProcessingStatus(admin);

        expect(reads).toBe(2);
    });
});
