import {
    sortOverride,
    sortTakesBookmark,
    type CollectionKind,
    type SavedFilter,
} from "@private-stock/core";

import { effectiveSort, hasLook, matchesSavedQuery, parseView } from "./libraryQuery";
import { parsePlaylistView, playlistIdFromPath } from "./playlistView";
import { pathOf } from "./returnTo";
import { walksShowcaseSet } from "./showcase/set";

/** The list a bookmark set from the viewer goes in (§14c "A bookmark"). */
export interface BookmarkTarget {
    kind: CollectionKind;
    collectionId: string;
}

/**
 * Which list's bookmark the viewer may set, from the address it was opened from, or null.
 *
 * The same rule as the pages themselves: a playlist in its stored order, or a saved view open as
 * saved -- not narrowed, re-sorted or shuffled, and in an order that holds still. The showcase
 * and the tasting walk their own pages, and a shelf has no list behind it, so neither is one.
 */
export const bookmarkTargetOf = (
    returnTo: string | null,
    savedFilters: SavedFilter[] | undefined
): BookmarkTarget | null => {
    if (!returnTo || walksShowcaseSet(pathOf(returnTo))) {
        return null;
    }

    const params = new URLSearchParams(
        returnTo.includes("?") ? returnTo.slice(returnTo.indexOf("?")) : ""
    );
    const playlistId = playlistIdFromPath(returnTo);

    if (playlistId) {
        return parsePlaylistView(params).seed === null
            ? { kind: "playlist", collectionId: playlistId }
            : null;
    }

    if (pathOf(returnTo) !== "/") {
        return null;
    }

    const view = parseView(params);
    const filter = view.filterId
        ? savedFilters?.find((candidate) => candidate.id === view.filterId)
        : undefined;

    if (
        !filter?.query ||
        hasLook(view) ||
        view.kind === "clip" ||
        view.kind === "capture" ||
        !matchesSavedQuery(view, filter.query)
    ) {
        return null;
    }

    const sort =
        sortOverride({
            ...view,
            lookText: undefined,
            like: undefined,
            pour: view.pour ?? undefined,
        }) ?? effectiveSort(view);

    return sortTakesBookmark(sort) ? { kind: "filter", collectionId: filter.id } : null;
};
