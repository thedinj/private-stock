import type { CollectionBookmarkMark } from "@private-stock/core";
import type { CollectionBookmarkRow } from "@private-stock/db";

/**
 * A stored bookmark as a list of collections shows it (§14c "A bookmark"): how far down, as of
 * when it was set. Its own module so the collection services and `bookmarkService`, which reads
 * through them, do not import each other.
 */
export const toBookmarkMark = (
    row: CollectionBookmarkRow | null | undefined
): CollectionBookmarkMark | null =>
    row ? { position: row.position, total: row.total, setAt: row.setAt } : null;
