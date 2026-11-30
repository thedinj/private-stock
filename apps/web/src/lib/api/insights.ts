"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { InsightDismissal, InsightsResponse } from "@private-stock/core";

import { api } from "./client";
import { queryKeys } from "./queryKeys";

/**
 * Insights, client side (§14i).
 *
 * One query: the snapshot the worker last wrote, as this person may see it. While a pass is
 * queued or running the page asks again every few seconds, so a Refresh lands without a reload;
 * otherwise it is as fresh as the worker made it, and refetching would only read the same row.
 */

const POLL_WHILE_REFRESHING_MS = 5_000;

export const useInsights = () =>
    useQuery({
        queryKey: queryKeys.insights(),
        queryFn: () => api<InsightsResponse>("/api/insights"),
        staleTime: 60_000,
        refetchInterval: (query) =>
            query.state.data?.refreshing ? POLL_WHILE_REFRESHING_MS : false,
    });

/** Ask for a new pass now. The page shows it as coming until the poll sees it written. */
export const useRefreshInsights = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: () => api<{ refreshing: true }>("/api/insights/refresh", { method: "POST" }),
        onSuccess: () => {
            queryClient.setQueryData<InsightsResponse>(queryKeys.insights(), (current) =>
                current ? { ...current, refreshing: true } : current
            );
            void queryClient.invalidateQueries({ queryKey: queryKeys.insights() });
        },
    });
};

/**
 * Put an entry away on one list. Taken off the list in the cache at once -- the answer is not
 * in doubt, and a row that lingers until the refetch reads as the press not having worked.
 */
export const useDismissInsight = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (input: InsightDismissal) =>
            api<{ dismissed: boolean }>("/api/insights/dismissals", {
                method: "POST",
                body: JSON.stringify(input),
            }),
        onMutate: ({ list, tagId }) => {
            queryClient.setQueryData<InsightsResponse>(queryKeys.insights(), (current) => {
                const insights = current?.insights;

                if (!current || !insights) return current;

                const drop = (rows: (typeof insights.tags.performer)[typeof list]) =>
                    rows.filter((row) => row.tagId !== tagId);

                return {
                    ...current,
                    insights: {
                        ...insights,
                        tags: {
                            performer: {
                                ...insights.tags.performer,
                                [list]: drop(insights.tags.performer[list]),
                            },
                            source: {
                                ...insights.tags.source,
                                [list]: drop(insights.tags.source[list]),
                            },
                        },
                    },
                };
            });
        },
        onSettled: () => {
            void queryClient.invalidateQueries({ queryKey: queryKeys.insights() });
        },
    });
};
