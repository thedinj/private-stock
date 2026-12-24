import type { DescribedKind, FilterGroup } from "@private-stock/core";

import type { ChipState } from "./tagLogic";

/**
 * Asking for performers or sources by the keywords on them (§6 "Keywords on performers and
 * sources") on a Tags page, which keeps the picks in its address (`tagBrowseView`).
 */

export interface KeywordPicks {
    with: string[];
    without: string[];
    /**
     * Whether one performer has all of `with`, or any of it. "All" until somebody says
     * otherwise, as every facet's picks are.
     */
    match: "any" | "all";
}

/** Most keywords one rule may hold, as the schema has it. */
const PICK_LIMIT = 20;

export const pickState = (picks: KeywordPicks, keywordId: string): ChipState =>
    picks.with.includes(keywordId) ? "with" : picks.without.includes(keywordId) ? "without" : "off";

/** Off, with, without, off: the cycle of every chip in the panel (§14e). */
export const cyclePick = (picks: KeywordPicks, keywordId: string): KeywordPicks => {
    const state = pickState(picks, keywordId);
    const without = picks.without.filter((id) => id !== keywordId);
    const having = picks.with.filter((id) => id !== keywordId);

    if (state === "off") {
        return { ...picks, with: [...having, keywordId].slice(0, PICK_LIMIT) };
    }

    return {
        ...picks,
        with: having,
        without: state === "with" ? [...without, keywordId].slice(0, PICK_LIMIT) : without,
    };
};

/**
 * The picks as the library's filter, for a way there from a Tags page: the Advanced editor's own
 * groups, since the panel's Keywords section asks of performers and sources together.
 */
export const describedGroups = (kind: DescribedKind, picks: KeywordPicks): FilterGroup[] => [
    ...(picks.with.length === 0
        ? []
        : [
              {
                  match: "all" as const,
                  rules: [{ t: "described" as const, kind, ids: picks.with, match: picks.match }],
              },
          ]),
    // None of them: a performer with any one is enough to leave an item out.
    ...(picks.without.length === 0
        ? []
        : [
              {
                  match: "none" as const,
                  rules: [
                      { t: "described" as const, kind, ids: picks.without, match: "any" as const },
                  ],
              },
          ]),
];
