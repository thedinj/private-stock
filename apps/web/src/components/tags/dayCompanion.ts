import { COMPANION_STRIPS, type MediaListItem, type TagCompanion } from "@private-stock/core";

/**
 * The companion a tag's "With …" shelf shows today (§6 "A tag's shelves"): one of those with a
 * strip, chosen by the page's seed, among those with something on it no other shelf already
 * shows. The shelf and "Found with" both ask, so the one on the shelf is not also a row below it.
 */
export const dayCompanion = (
    companions: TagCompanion[],
    seed: number,
    taken: ReadonlySet<string>
): { companion: TagCompanion; items: MediaListItem[] } | null => {
    const candidates = companions
        .slice(0, COMPANION_STRIPS)
        .map((companion) => ({
            companion,
            items: companion.strip.filter((item) => !taken.has(item.id)),
        }))
        .filter((candidate) => candidate.items.length > 0);

    return candidates.length > 0 ? candidates[seed % candidates.length] : null;
};
