import type { NukeItem, NukeReach } from "./schemas/clearOut.js";

/**
 * Where a nuke puts each of a performer's items (§10j), decided in one place so the dialog
 * that shows it and the send that does it cannot disagree.
 *
 * - **Shared:** someone else is in it. Always stays, whoever they are.
 * - **Stays:** someone else rated it 3★+, favourited it or gave it a keyword, or it is in a
 *   playlist (fixed); it has clips or a keyword, whatever the reach, as the pile keeps them by
 *   default; it is your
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
    "shared" | "alwaysKeep" | "hasClip" | "hasKeyword" | "rating" | "favorite"
>;

export interface NukeMoves {
    toGoes: ReadonlySet<string>;
    toStays: ReadonlySet<string>;
}

/** Whether a tile can be moved by hand at all. */
export const nukeMovable = (item: NukeFacts): boolean => !item.shared && !item.alwaysKeep;

export const nukeDefault = (item: NukeFacts, reach: NukeReach): NukeVerdict => {
    if (item.shared) return "shared";
    if (item.alwaysKeep || item.hasClip || item.hasKeyword) return "stays";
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
