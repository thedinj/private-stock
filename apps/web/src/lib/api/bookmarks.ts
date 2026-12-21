"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { CollectionBookmarkResponse, CollectionKind } from "@private-stock/core";

import { api } from "./client";
import { queryKeys } from "@/lib/api/queryKeys";

/**
 * Bookmarks in saved views and playlists, client side (§14c "A bookmark").
 *
 * A saved view's route is `/api/filters/:id/bookmark`, a playlist's `/api/playlists/:id/bookmark`;
 * everything else about the two is the same.
 */
const routeOf = (kind: CollectionKind, collectionId: string): string =>
    `/api/${kind === "filter" ? "filters" : "playlists"}/${collectionId}/bookmark`;

/**
 * This viewer's bookmark, when `enabled` (the list is open as saved, in an order that keeps one).
 *
 * Asked again each time the list is opened rather than kept for minutes: where the place falls
 * moves as items are tagged out of the view, and the answer is one range count.
 */
export const useBookmark = (kind: CollectionKind, collectionId: string | null, enabled: boolean) =>
    useQuery({
        queryKey: queryKeys.bookmarks.of(kind, collectionId ?? ""),
        queryFn: () => api<CollectionBookmarkResponse>(routeOf(kind, collectionId ?? "")),
        enabled: enabled && collectionId !== null,
        staleTime: 0,
    });

/**
 * Set (a media id) or clear (null) the bookmark.
 *
 * The answer is written straight into the bookmark's cache, and the collection lists are
 * refetched for the mark on each row of Views & playlists -- the list key alone, `exact`, so a
 * playlist's pages are not fetched again for it.
 */
export const useSetBookmark = (kind: CollectionKind, collectionId: string | null) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (mediaId: string | null) =>
            api<CollectionBookmarkResponse>(routeOf(kind, collectionId ?? ""), {
                method: mediaId === null ? "DELETE" : "PUT",
                ...(mediaId !== null && { body: JSON.stringify({ mediaId }) }),
            }),
        onSuccess: (response) => {
            queryClient.setQueryData(queryKeys.bookmarks.of(kind, collectionId ?? ""), response);
            void queryClient.invalidateQueries({
                queryKey: kind === "filter" ? queryKeys.savedFilters() : queryKeys.playlists.all(),
                exact: true,
            });
        },
    });
};
