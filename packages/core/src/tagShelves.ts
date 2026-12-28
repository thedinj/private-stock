/**
 * A tag's shelves (§6 "A tag's shelves"): which ones a page shows today, in what order, and the
 * library question each one asks.
 *
 * Pure, so the mix is the same on every reader and can be tested without a database. The service
 * asks the questions; the page builds each heading's link from the same answer, so a shelf and
 * the grid it opens cannot disagree.
 */

import { shuffleKey } from "./libraryMerge.js";
import type { MediaKind } from "./domain.js";
import type { MediaQuery } from "./schemas/media.js";
import { SHARP_OR_SMOOTH, type TagShelfId } from "./schemas/tagBrowse.js";

/** How many of the pool a page shows on a given day, after Recently added. */
export const TAG_SHELF_MIX = 3;

/**
 * Shelves drawn at half the page's width, two abreast when they land together. Short questions,
 * whose answers are a glance rather than a row to browse.
 */
export const HALF_SHELVES: ReadonlySet<TagShelfId> = new Set(["quick", "hearts", "toRate"]);

/**
 * Shelves whose title promises the whole answer: the best rated, the hearts. They repeat what
 * another shelf shows, because leaving it out would make them wrong -- "Top rated" opening on a
 * 3★ while the 5★s sit in Recently added. Every other shelf is a sample, true with items missing.
 */
export const WHOLE_TRUTH_SHELVES: ReadonlySet<TagShelfId> = new Set(["topRated", "hearts"]);

/**
 * How many items a shelf takes: about what its two rows show on a wide screen, so an item no row
 * would draw is not kept from the shelves below it. Portraits are narrow, so their shelf holds
 * twice as many. Any fewer and a row would stop short of the page's edge.
 */
export const tagShelfLength = (id: TagShelfId): number => (id === "upright" ? 24 : 12);

/** "Worth another look": rated this high or better... */
const REDISCOVER_MIN_RATING = 4;
/** ...and not opened for this many days. One of the Watched filter's own choices. */
const REDISCOVER_DAYS = 180;
/** "Quick ones": up to this long. */
const QUICK_SECONDS = 300;

/**
 * The library question a shelf asks, over the tag's items of the page's kind, or null for a
 * shelf the kind cannot have -- a photo has no length and no frame rate, and is not "watched".
 * "with" is not a library question here: its companion is chosen by the page.
 */
export const tagShelfQuery = (id: TagShelfId, kind: MediaKind): Partial<MediaQuery> | null => {
    const video = kind === "video";

    switch (id) {
        case "recent":
            return { sort: "addedAt" };
        case "unwatched":
            return { sort: "addedAt", watched: "never" };
        case "rediscover":
            return {
                sort: "rating",
                minRating: REDISCOVER_MIN_RATING,
                notSeenFor: REDISCOVER_DAYS,
            };
        case "upright":
            return { sort: "addedAt", orientation: "portrait" };
        case "quick":
            return video ? { sort: "addedAt", maxDurationSec: QUICK_SECONDS } : null;
        // `minRating` for the reason the room's "Top rated" has it: unrated items would otherwise
        // fill the row of things somebody judged.
        case "topRated":
            return { sort: "rating", minRating: 1 };
        // Sharpest first, so the 4K leads and the 60 fps 1080p follows.
        case "sharpOrSmooth":
            return video ? { sort: "resolution", groups: [SHARP_OR_SMOOTH] } : null;
        case "hearts":
            return { sort: "addedAt", favorite: "yes" };
        // Seen to the end and never judged: the tidying shelf.
        case "toRate":
            return video ? { sort: "lastViewed", watched: "yes", unrated: "yes" } : null;
        case "with":
        case "photos":
            return null;
    }
};

/** The pool the day's mix is drawn from. Recently added and Photos are not in it: they always show. */
const POOL: readonly TagShelfId[] = [
    "unwatched",
    "rediscover",
    "with",
    "upright",
    "quick",
    "topRated",
    "sharpOrSmooth",
    "hearts",
    "toRate",
];

/**
 * The pool in the order the day draws it, for one tag.
 *
 * The service walks it and keeps the first `TAG_SHELF_MIX` that have anything on them, so a tag
 * with no portraits still shows three shelves. The tag is part of the key, so two tags opened on
 * the same day do not show the same three questions. `with` is filled from
 * "Found with", which every tag has.
 */
export const tagShelfDraw = (tagId: string, seed: number, kind: MediaKind): TagShelfId[] =>
    POOL.filter((id) => id === "with" || tagShelfQuery(id, kind) !== null)
        .map((id) => ({ id, key: shuffleKey(`${tagId}:${id}`, seed) }))
        .sort((a, b) => a.key - b.key)
        .map(({ id }) => id);

/**
 * The day's shelves in page order: whole-width ones as drawn, then the half-width ones, so two
 * of them land side by side rather than either side of a whole one.
 */
export const arrangeTagShelves = (drawn: readonly TagShelfId[]): TagShelfId[] => [
    ...drawn.filter((id) => !HALF_SHELVES.has(id)),
    ...drawn.filter((id) => HALF_SHELVES.has(id)),
];

/**
 * The order shelves claim their items in: the ones that repeat first, so the samples work around
 * them, then page order, so a shelf never loses an item to one drawn below it.
 */
export const tagShelfClaims = (drawn: readonly TagShelfId[]): TagShelfId[] => {
    const arranged = arrangeTagShelves(drawn);

    return [
        ...arranged.filter((id) => WHOLE_TRUTH_SHELVES.has(id)),
        ...arranged.filter((id) => !WHOLE_TRUTH_SHELVES.has(id)),
    ];
};
