"use client";

import { keepPreviousData, queryOptions } from "@tanstack/react-query";

import type { FindMatches } from "@private-stock/core";

import type { FindChoice } from "@/lib/findChoice";

import { BACKGROUND } from "./background";
import { api } from "./client";
import { queryKeys } from "./queryKeys";

/** A moment of an item: in ms for a video, null for a photograph. */
export interface Moment {
    id: string;
    atMs: number | null;
    /** Whose pose, by where they are in the frame; without one, the most prominent person's. */
    who?: string | null;
}

/** What matches a moment (§5e "Find and leap"), best first. */
export const fetchMatches = (
    { id, atMs, who }: Moment,
    { look, pose, person, performer }: FindChoice,
    more: { skip?: readonly string[]; limit?: number } = {}
): Promise<FindMatches> => {
    const params = new URLSearchParams({ person });

    if (look) params.set("look", "1");
    if (pose) params.set("pose", "1");
    if (pose && who) params.set("who", who);
    if (atMs !== null) params.set("at", String(atMs));
    if (performer !== null) params.set("performer", performer);
    if (more.skip?.length) params.set("skip", more.skip.join(","));
    if (more.limit !== undefined) params.set("limit", String(more.limit));

    return api<FindMatches>(`/api/media/${id}/matches?${params.toString()}`);
};

/** The tray's grid for a pinned frame. */
export const matchesQuery = (pin: Moment, choice: FindChoice) =>
    queryOptions({
        queryKey: queryKeys.media.matches(pin, choice),
        queryFn: () => fetchMatches(pin, choice),
        placeholderData: keepPreviousData,
        staleTime: 5 * 60_000,
        meta: BACKGROUND,
    });
