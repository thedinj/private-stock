"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type {
    InsightDismissal,
    InsightListKind,
    InsightTagRow,
    InsightsResponse,
    InsightsView,
} from "@private-stock/core";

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

/** Rewrite the cached view, if there is one. */
const editView = (
    queryClient: ReturnType<typeof useQueryClient>,
    edit: (view: InsightsView) => InsightsView
): void => {
    queryClient.setQueryData<InsightsResponse>(queryKeys.insights(), (current) =>
        current?.insights ? { ...current, insights: edit(current.insights) } : current
    );
};

/**
 * Put an entry away on one list. Taken off the list and onto the put-away list in the cache at
 * once -- the answer is not in doubt, and a row that lingers until the refetch reads as the
 * press not having worked.
 */
export const useDismissInsight = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ list, row }: { list: InsightListKind; row: InsightTagRow }) =>
            api<{ dismissed: boolean }>("/api/insights/dismissals", {
                method: "POST",
                body: JSON.stringify({ list, tagId: row.tagId } satisfies InsightDismissal),
            }),
        onMutate: ({ list, row }) => {
            editView(queryClient, (view) => ({
                ...view,
                tags: {
                    performer: {
                        ...view.tags.performer,
                        [list]: view.tags.performer[list].filter(
                            (other) => other.tagId !== row.tagId
                        ),
                    },
                },
                dismissed: [
                    {
                        list,
                        tagId: row.tagId,
                        name: row.name,
                        pictureUrl: row.pictureUrl,
                        favorite: row.favorite,
                    },
                    ...view.dismissed.filter(
                        (other) => !(other.list === list && other.tagId === row.tagId)
                    ),
                ],
            }));
        },
        onSettled: () => {
            void queryClient.invalidateQueries({ queryKey: queryKeys.insights() });
        },
    });
};

/**
 * Bring a put-away entry back. Off the put-away list at once; back on its own list when the
 * refetch reads the snapshot again, and only if it still qualifies there.
 */
export const useBringBackInsight = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (input: InsightDismissal) =>
            api<{ dismissed: boolean }>("/api/insights/dismissals", {
                method: "DELETE",
                body: JSON.stringify(input),
            }),
        onMutate: ({ list, tagId }) => {
            editView(queryClient, (view) => ({
                ...view,
                dismissed: view.dismissed.filter(
                    (other) => !(other.list === list && other.tagId === tagId)
                ),
            }));
        },
        onSettled: () => {
            void queryClient.invalidateQueries({ queryKey: queryKeys.insights() });
        },
    });
};
