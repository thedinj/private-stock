"use client";

import { useCallback, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import type {
    BulkActionFailure,
    ClearOutBatchResponse,
    ClearOutStartInput,
    ClearOutStartResponse,
} from "@private-stock/core";

import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { invalidateListable } from "@/lib/api/trash";

/**
 * Sending a clear-out to the bin, batch after batch (§10j).
 *
 * The page asks for the next fifty until the server says it has reached the end, as "Delete
 * every identical copy" does (§10e). "Stop after this batch" is honoured between requests, so a
 * send can be stopped part way and what it did is still one clear-out in the bin.
 */

export type ClearOutRunPhase = "idle" | "running" | "stopping" | "done" | "stopped" | "failed";

export interface ClearOutRunState {
    phase: ClearOutRunPhase;
    planned: number;
    plannedBytes: number;
    trashed: number;
    bytes: number;
    failures: BulkActionFailure[];
    /** What went wrong, when the run itself could not go on. */
    error: string | null;
}

const IDLE: ClearOutRunState = {
    phase: "idle",
    planned: 0,
    plannedBytes: 0,
    trashed: 0,
    bytes: 0,
    failures: [],
    error: null,
};

export const useClearOutRun = () => {
    const queryClient = useQueryClient();
    const [state, setState] = useState<ClearOutRunState>(IDLE);
    const stopRequested = useRef(false);

    const start = useCallback(
        async (input: ClearOutStartInput) => {
            stopRequested.current = false;
            setState({ ...IDLE, phase: "running" });

            try {
                const started = await api<ClearOutStartResponse>("/api/clear-out/runs", {
                    method: "POST",
                    body: JSON.stringify(input),
                });

                setState((now) => ({
                    ...now,
                    planned: started.planned,
                    plannedBytes: started.plannedBytes,
                }));

                let cursor: string | null = null;

                for (;;) {
                    const batch: ClearOutBatchResponse = await api<ClearOutBatchResponse>(
                        `/api/clear-out/runs/${started.id}/batch`,
                        { method: "POST", body: JSON.stringify({ cursor }) }
                    );

                    cursor = batch.cursor;
                    setState((now) => ({
                        ...now,
                        trashed: batch.totalTrashed,
                        bytes: batch.totalBytes,
                        failures: [...now.failures, ...batch.failed],
                    }));

                    if (batch.done) {
                        setState((now) => ({ ...now, phase: "done" }));
                        break;
                    }

                    if (stopRequested.current) {
                        setState((now) => ({ ...now, phase: "stopped" }));
                        break;
                    }
                }
            } catch (error) {
                setState((now) => ({
                    ...now,
                    phase: "failed",
                    error: error instanceof Error ? error.message : "The send stopped",
                }));
            } finally {
                // What left the library left every list of it, and the bin gained a clear-out.
                invalidateListable(queryClient);
                // A performer's counts and ratings on their own page.
                void queryClient.invalidateQueries({ queryKey: queryKeys.tags.all() });
            }
        },
        [queryClient]
    );

    const stop = useCallback(() => {
        stopRequested.current = true;
        setState((now) => (now.phase === "running" ? { ...now, phase: "stopping" } : now));
    }, []);

    const reset = useCallback(() => setState(IDLE), []);

    return { state, start, stop, reset };
};
