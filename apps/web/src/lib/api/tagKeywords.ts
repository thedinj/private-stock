"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type {
    CarriedKeywordsResponse,
    ChangeTagKeywordsInput,
    ChangeTagKeywordsResult,
    DescribedKind,
    KeywordsInUseResponse,
    ReachableKeywordsResponse,
} from "@private-stock/core";

import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { invalidateVocabulary } from "@/lib/api/tags";

/** Keywords on performers and sources (§6 "Keywords on performers and sources"). */

/** The keywords on any performer, or any source: what the filters offer. */
export const useKeywordsInUse = (kind: DescribedKind) =>
    useQuery({
        queryKey: queryKeys.tags.keywordsInUse(kind),
        queryFn: () => api<KeywordsInUseResponse>(`/api/tags/keywords?kind=${kind}`),
        staleTime: 5 * 60_000,
    });

/** The keywords any performer, or any source, has on them or on their items (§6). */
export const useReachableKeywords = (kind: DescribedKind) =>
    useQuery({
        queryKey: queryKeys.tags.keywordsReachable(kind),
        queryFn: () => api<ReachableKeywordsResponse>(`/api/tags/keywords/reachable?kind=${kind}`),
        staleTime: 5 * 60_000,
    });

/** The keywords a selection of performers or sources carries, and how many carry each. */
export const useCarriedKeywords = (tagIds: string[]) => {
    const ids = [...tagIds].sort().join(",");

    return useQuery({
        queryKey: queryKeys.tags.keywordsCarried(ids),
        queryFn: () =>
            api<CarriedKeywordsResponse>(
                `/api/tags/keywords/carried?${new URLSearchParams({ ids })}`
            ),
        enabled: ids !== "",
        placeholderData: keepPreviousData,
    });
};

/**
 * Puts keywords on performers or sources, or takes them off. The whole vocabulary cascade: the
 * library is filtered by them, and a name may have been coined or retired.
 */
export const useChangeTagKeywords = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (input: ChangeTagKeywordsInput) =>
            api<ChangeTagKeywordsResult>("/api/tags/keywords", {
                method: "POST",
                body: JSON.stringify(input),
            }),
        onSuccess: () => invalidateVocabulary(queryClient),
    });
};
