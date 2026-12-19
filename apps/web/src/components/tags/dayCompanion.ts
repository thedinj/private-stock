import {
    COMPANION_STRIPS,
    type MediaListItem,
    type TagCompanion,
    type TagCompanionsResponse,
} from "@private-stock/core";

/**
 * The companion a tag's "With …" shelf shows today (§6 "A tag's shelves"): one of the people with
 * a strip, chosen by the page's seed, among those with something on it no other shelf already
 * shows. Always a person -- "With" a source or a keyword is not the question the shelf asks. The
 * shelf and "Appears with" both ask, so the one on the shelf is not also a row below it.
 */
export const dayCompanion = (
    companions: TagCompanionsResponse,
    seed: number,
    taken: ReadonlySet<string>
): { companion: TagCompanion; items: MediaListItem[] } | null => {
    const people = companions.facets.find((facet) => facet.kind === "performer");
    const candidates = (people?.mostShared ?? [])
        .slice(0, COMPANION_STRIPS)
        .map((companion) => ({
            companion,
            items: companion.strip.filter((item) => !taken.has(item.id)),
        }))
        .filter((candidate) => candidate.items.length > 0);

    return candidates.length > 0 ? candidates[seed % candidates.length] : null;
};
