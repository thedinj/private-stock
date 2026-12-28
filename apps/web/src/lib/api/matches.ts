"use client";

import { keepPreviousData, queryOptions } from "@tanstack/react-query";

import type { FindMatches } from "@private-stock/core";

import type { FindPersonChoice } from "@/lib/findPerson";

import { BACKGROUND } from "./background";
import { api } from "./client";
import { queryKeys } from "./queryKeys";

/** A moment of an item: in ms for a video, null for a photograph. */
export interface Moment {
    id: string;
    atMs: number | null;
}

/** What matches a moment (§5e "Find and leap"), best first. */
export const fetchMatches = (
    { id, atMs }: Moment,
    { person, performer }: FindPersonChoice,
    more: { skip?: readonly string[]; limit?: number } = {}
): Promise<FindMatches> => {
    const params = new URLSearchParams({ person });

    if (atMs !== null) params.set("at", String(atMs));
    if (performer !== null) params.set("performer", performer);
    if (more.skip?.length) params.set("skip", more.skip.join(","));
    if (more.limit !== undefined) params.set("limit", String(more.limit));

    return api<FindMatches>(`/api/media/${id}/matches?${params.toString()}`);
};

/** The tray's grid for a pinned frame. */
export const matchesQuery = (pin: Moment, choice: FindPersonChoice) =>
    queryOptions({
        queryKey: queryKeys.media.matches(pin.id, pin.atMs, choice.person, choice.performer),
        queryFn: () => fetchMatches(pin, choice),
        placeholderData: keepPreviousData,
        staleTime: 5 * 60_000,
        meta: BACKGROUND,
    });
