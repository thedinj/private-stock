import type { NukeItem, NukeReach } from "./schemas/clearOut.js";

/**
 * Where a nuke puts each of a performer's items (§10j), decided in one place so the dialog
 * that shows it and the send that does it cannot disagree.
 *
 * - **Shared:** someone else is in it. Always stays, whoever they are.
 * - **Stays:** someone else rated it 3★+ or favourited it (fixed); you spared it or cut clips
 *   from it, whatever the reach, as the pile keeps clips by default; it is your
 *   favourite, unless "everything solo" and "favourites too" are both on; you rated it 3★+,
 *   unless "everything solo" is on.
 * - **Goes:** everything else that is theirs alone, seen or not.
 *
 * A tile moved by hand overrides the default, except where it is fixed: shared, or someone
 * else's to keep.
 */
export type NukeVerdict = "goes" | "stays" | "shared";

export type NukeFacts = Pick<
    NukeItem,
    "shared" | "othersKeep" | "hasClip" | "rating" | "favorite" | "spared"
>;

export interface NukeMoves {
    toGoes: ReadonlySet<string>;
    toStays: ReadonlySet<string>;
}

/** Whether a tile can be moved by hand at all. */
export const nukeMovable = (item: NukeFacts): boolean => !item.shared && !item.othersKeep;

export const nukeDefault = (item: NukeFacts, reach: NukeReach): NukeVerdict => {
    if (item.shared) return "shared";
    if (item.othersKeep || item.spared || item.hasClip) return "stays";
    if (item.favorite && !(reach.everythingSolo && reach.favouritesToo)) return "stays";
    if ((item.rating ?? 0) >= 3 && !reach.everythingSolo) return "stays";

    return "goes";
};

export const nukeVerdict = (
    item: NukeFacts & { id: string },
    reach: NukeReach,
    moves: NukeMoves
): NukeVerdict => {
    if (nukeMovable(item)) {
        if (moves.toGoes.has(item.id)) return "goes";
        if (moves.toStays.has(item.id)) return "stays";
    }

    return nukeDefault(item, reach);
};
