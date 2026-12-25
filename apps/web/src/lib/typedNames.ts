import { normalizeName, type Tag } from "@private-stock/core";

/** Whether a tag answers to a name, normalized: by its own, or by an alias. */
export const answersTo = (tag: Pick<Tag, "name" | "aliases">, normalized: string): boolean =>
    [tag.name, ...(tag.aliases ?? [])].some((name) => normalizeName(name) === normalized);

/**
 * The tags a typing box can offer, one for each name (§6 "One keyword box").
 *
 * A keyword may be both yours and the library's. The box sends the name, and the server gives
 * yours; offering the library's beside it would be a choice that is not one.
 */
export const oneOfEachName = <T extends Pick<Tag, "name" | "aliases" | "private">>(
    tags: T[]
): T[] => {
    const own = tags.filter((tag) => tag.private);

    return tags.filter(
        (tag) => tag.private || !own.some((mine) => answersTo(mine, normalizeName(tag.name)))
    );
};
