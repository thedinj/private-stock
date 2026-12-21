import { z } from "zod";

import { isShuffle, type MediaSort } from "./media.js";

/**
 * Bookmarks: one person's place in a long saved view or playlist (§14c "A bookmark").
 *
 * Set by hand, like a ribbon left in a book, and never moved by browsing: going back to look at
 * something must not lose the place. One per person per collection; setting another moves it.
 */

/**
 * Whether a list in this order can hold a bookmark.
 *
 * Only an order that holds still. A shuffle has no "where I was", relevance and a look rank
 * against words or a picture that are not part of the view, and a pour is dealt afresh. The
 * sort asked for here is the one the server runs (`sortOverride` applied), not the one stored.
 */
export const sortTakesBookmark = (sort: MediaSort): boolean =>
    !isShuffle(sort) && sort !== "relevance" && sort !== "look" && sort !== "pour";

/** Bookmark this item. The server works out where it sits; the client only says which. */
export const setCollectionBookmarkSchema = z.object({ mediaId: z.string().min(1).max(64) });
export type SetCollectionBookmarkInput = z.infer<typeof setCollectionBookmarkSchema>;

/**
 * A bookmark as a list of collections shows it: how far down, as of when it was set.
 *
 * The index never counts a view (a count is a scan of everything it matches), so `total` is the
 * count taken when the bookmark was set. It says how far down the list the place is, not how
 * much of it is done.
 */
export const collectionBookmarkMarkSchema = z.object({
    /** Zero-based, when it was set. */
    position: z.number().int(),
    total: z.number().int(),
    setAt: z.string(),
});
export type CollectionBookmarkMark = z.infer<typeof collectionBookmarkMarkSchema>;

/** A bookmark as its own list shows it: where it is now. */
export const collectionBookmarkSchema = collectionBookmarkMarkSchema.extend({
    mediaId: z.string(),
    /**
     * The zero-based page that holds the place now, or null when the list's order is no longer
     * the one the bookmark was set under (the view was re-sorted and saved, say). Null hides
     * Continue; the bookmark itself is kept, in case the order comes back.
     */
    page: z.number().int().nullable(),
    /** Where the place falls now, zero-based, when `page` is known; null when it is not. */
    at: z.number().int().nullable(),
    /** Items that arrived after the bookmark was set and sort above it. */
    newSince: z.number().int(),
});
export type CollectionBookmark = z.infer<typeof collectionBookmarkSchema>;

export const collectionBookmarkResponseSchema = z.object({
    bookmark: collectionBookmarkSchema.nullable(),
});
export type CollectionBookmarkResponse = z.infer<typeof collectionBookmarkResponseSchema>;
