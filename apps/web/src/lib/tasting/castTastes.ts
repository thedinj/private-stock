import type { MediaListItem } from "@private-stock/core";

import type { TasteCut } from "../cast/CastProvider";
import type { Segment } from "./segment";
import { seek, type Pages, type Position } from "./sequence";

/**
 * Which of the tasting's items go to a TV, and as what (§14g, "On a TV"), kept apart from the
 * SDK so they can be tested without one.
 */

/** A film queued on the TV, and where in the set it was found. */
export interface QueuedFilm {
    item: MediaListItem;
    position: Position;
}

/**
 * The films after `from` in the tasting's walk, at most `count`, leaving out anything in `skip`.
 *
 * Films only: a picture in a TV's queue never ends, so the TV's tasting is of the films and
 * passes the photographs by. Stops at a page that has not been fetched -- `need` names it -- and
 * after a whole lap, so a small set is queued once rather than over and over.
 */
export const nextFilms = (
    pages: Pages,
    from: Position,
    failed: ReadonlySet<string>,
    skip: ReadonlySet<string>,
    count: number
): { films: QueuedFilm[]; need: number | null } => {
    const films: QueuedFilm[] = [];
    const seen = new Set<string>();
    let position = from;

    // A lap is bounded by the items loaded; this is only a backstop.
    let budget = 1;

    for (const page of pages.values()) {
        budget += page.items.length;
    }

    while (films.length < count && budget > 0) {
        budget -= 1;

        const found = seek({ kind: "step", from: position, direction: 1 }, pages, failed);

        if (found.kind === "need") {
            return { films, need: found.page };
        }

        if (found.kind === "none" || seen.has(found.item.id)) {
            break;
        }

        seen.add(found.item.id);
        position = found.position;

        if (found.item.kind === "video" && !skip.has(found.item.id)) {
            films.push({ item: found.item, position });
        }
    }

    return { films, need: null };
};

/**
 * The cut the server makes for a taste: the segment's start, to the whole second (the server
 * keys its cache by seconds), for the clip length.
 */
export const tasteCut = (segment: Segment, clipMs: number): TasteCut => ({
    startMs: Math.floor(segment.startMs / 1000) * 1000,
    lengthMs: clipMs,
});
