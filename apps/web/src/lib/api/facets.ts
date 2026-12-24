"use client";

import { useMemo } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
    describingIdsInGroups,
    tagIdsInGroups,
    type FacetsResponse,
    type TagNamesResponse,
} from "@private-stock/core";

import { api } from "@/lib/api/client";
import { useLibraries } from "@/lib/api/libraries";
import { queryKeys } from "@/lib/api/queryKeys";
import { useReviewPasses } from "@/lib/api/reviewPasses";
import type { FilterNames } from "@/lib/filterWords";
import type { LibraryView } from "@/lib/libraryQuery";

/**
 * Every tag id the view's filter uses as a control -- with, without, or inside a group --
 * sorted, so the same selection in another order is the same cache entry.
 */
const selectedTagIds = (view: LibraryView): string[] =>
    [...new Set([...view.tags, ...view.notTags, ...tagIdsInGroups(view.groups)])].sort();

/**
 * The query string the panel's tags are asked with: the filter's tag ids, and which tab -- the
 * numbers are library-wide (§20 "Facets without counts"), but what a clip carries is not what
 * its video does. `FacetFind` adds its own facet and search to it.
 */
export const facetParams = (view: LibraryView): string => {
    const ids = selectedTagIds(view);
    const params = new URLSearchParams();

    if (ids.length > 0) params.set("selected", ids.join(","));
    // The Clips and All tabs offer the tags clips carry too, counted in clips -- which "or its
    // video" changes on the Clips tab (§14e "What a kind is").
    if (view.kind === "clip" || view.kind === "all") params.set("for", view.kind);
    if (view.kind === "clip" && view.orVideo) params.set("orVideo", "1");

    return params.toString().replace(/%2C/g, ",");
};

/**
 * The filter panel's tags for a view (§5c, §14e).
 *
 * A sort, a search or any filter but a tag asks nothing new: the key is the tag ids alone. On
 * the server the vocabulary behind it is held for a minute, so a new key is cheap too.
 */
export const useLibraryFacets = (view: LibraryView) => {
    const params = facetParams(view);

    return useQuery({
        queryKey: queryKeys.media.facetsFor(params),
        queryFn: () => api<FacetsResponse>(`/api/media/facets?${params}`),
        // Tagging invalidates this key; nothing else changes the answer within a visit.
        staleTime: 5 * 60_000,
        // The last answer stays up while a new selection is asked about. The panel draws only
        // the sections with something in them, so without this a tag chip clicked emptied the
        // column and refilled it a moment later.
        placeholderData: keepPreviousData,
    });
};

/**
 * Tells the server a chip was just set, so the panel offers that tag first next time (§14e
 * "Which chips a facet shows").
 *
 * Fire and forget: a pick that fails to be remembered costs a chip's position, not the filter.
 * The panel's answers are marked stale without refetching -- refetched there and then, the
 * recents would reshuffle the chips under the pointer that has just clicked one. They are asked
 * again when the selection next changes, which it is about to.
 */
export const useRecordTagPick = () => {
    const queryClient = useQueryClient();
    const mutation = useMutation({
        mutationFn: (tagId: string) =>
            api<void>(`/api/tags/${encodeURIComponent(tagId)}/pick`, { method: "POST" }),
        onSuccess: () =>
            queryClient.invalidateQueries({
                queryKey: queryKeys.media.facets(),
                refetchType: "none",
            }),
    });

    return mutation.mutate;
};

/**
 * What the view's filter names its tags, for the chips above the grid, the panel's sections
 * and the Advanced editor (§14e).
 *
 * Its own request, apart from the facets, and keyed by the ids alone: the chips above the grid
 * were paying for the panel's counts on every filter change, even with the panel shut.
 * The tag the filter looks for mentions of is named too.
 */
export const useTagNames = (view: LibraryView) => {
    const ids = [
        ...new Set([
            ...selectedTagIds(view),
            // Asked of performers rather than of items, so named here and not in the panel's own
            // selection, whose sections would offer them as an item's keywords.
            ...describingIdsInGroups(view.groups),
            ...(view.mentions ? [view.mentions] : []),
        ]),
    ]
        .sort()
        .join(",");

    return useQuery({
        queryKey: queryKeys.tags.names(ids),
        queryFn: () => api<TagNamesResponse>(`/api/tags/names?ids=${ids}`),
        enabled: ids.length > 0,
        staleTime: 5 * 60_000,
        placeholderData: keepPreviousData,
    });
};

/**
 * How this view's filter names its tags and libraries, for anything describing it in words.
 *
 * While the names load, the previous filter's answer stands in, and it may not name a tag the
 * new filter has just added; `describeRule` says "an unavailable tag" for that moment, which
 * is the same thing it says for a tag that has gone.
 */
export const useFilterNames = (view: LibraryView): FilterNames => {
    const { data: names } = useTagNames(view);
    const { data: libraries } = useLibraries();
    const { data: passes } = useReviewPasses();

    return useMemo(
        () => ({
            tag: (tagId) => names?.referencedTags[tagId]?.name,
            root: (rootId) => libraries?.libraries.find((library) => library.id === rootId)?.label,
            reviewPass: (passId) => passes?.passes.find((pass) => pass.id === passId)?.name,
        }),
        [names, libraries, passes]
    );
};
