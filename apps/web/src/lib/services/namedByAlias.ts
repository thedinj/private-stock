import { matchedAlias } from "@private-stock/core";
import { mentionRepo, tagRepo } from "@private-stock/db";

/** A tag an item's own text names. */
export interface NamedPair {
    mediaId: string;
    tagId: string;
    name: string;
}

export const pairKey = (mediaId: string, tagId: string): string => `${mediaId}:${tagId}`;

/**
 * Which alias each item's text names a tag by (§5b "Aliases"), keyed by `pairKey`; no entry when
 * its own name is there too.
 *
 * `MediaMention` keeps the tag and the field, not the name that matched, so the text is asked
 * again. Only for tags that have aliases: most have none, and their items' text is never read.
 */
export const aliasesNaming = (pairs: readonly NamedPair[]): Map<string, string> => {
    const aliases = tagRepo.aliasesByTag([...new Set(pairs.map((pair) => pair.tagId))]);
    const asked = pairs.filter((pair) => (aliases.get(pair.tagId)?.length ?? 0) > 0);

    if (asked.length === 0) {
        return new Map();
    }

    const texts = mentionRepo.textsOf([...new Set(asked.map((pair) => pair.mediaId))]);

    return new Map(
        asked.flatMap(({ mediaId, tagId, name }): [string, string][] => {
            const alias = matchedAlias(
                Object.values(texts.get(mediaId) ?? {}),
                name,
                aliases.get(tagId) ?? [],
                { near: false }
            );

            return alias === null ? [] : [[pairKey(mediaId, tagId), alias]];
        })
    );
};
