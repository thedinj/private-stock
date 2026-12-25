import {
    describedKinds,
    type Facet,
    type KeywordInUse,
    type KeywordsOn,
} from "@private-stock/core";

import { facetLabel, facetLabelPlural } from "./facetLabels";

/**
 * The Keywords section's chips once it looks on performers and sources too (§14e "Look on"): the
 * keywords items carry, and those that are on somebody, each saying whom it is on.
 */

export interface KeywordOnCarriers {
    tagId: string;
    name: string;
    private: boolean;
    aliases: string[];
    /** "12 performers · 3 sources". */
    note: string;
    /** Performers and sources together, for the order. */
    uses: number;
}

export interface KeywordChip {
    tagId: string;
    name: string;
    private: boolean;
    /** Items carrying it, or undefined when they are not looked at or not known. */
    uses?: number;
    note?: string;
}

/** Most keywords offered only for being on a performer or source; the rest are found by typing. */
export const CARRIED_CHIPS = 12;

const onKind = (count: number, kind: (typeof describedKinds)[number]): string =>
    `${count.toLocaleString()} ${(count === 1 ? facetLabel(kind) : facetLabelPlural(kind)).toLowerCase()}`;

/** The keywords on performers and those on sources as one list, the most used first. */
export const keywordsOnCarriers = (
    lists: Record<(typeof describedKinds)[number], readonly KeywordInUse[]>
): KeywordOnCarriers[] => {
    const merged = new Map<string, KeywordOnCarriers>();

    for (const kind of describedKinds) {
        for (const { tagId, name, aliases, uses, private: own } of lists[kind]) {
            const known = merged.get(tagId);
            const note = onKind(uses, kind);

            merged.set(
                tagId,
                known
                    ? { ...known, note: `${known.note} · ${note}`, uses: known.uses + uses }
                    : { tagId, name, private: own, aliases, note, uses }
            );
        }
    }

    return [...merged.values()].sort(
        (a, b) => b.uses - a.uses || a.name.localeCompare(b.name) || a.tagId.localeCompare(b.tagId)
    );
};

/**
 * The chips. Looking only on performers and sources leaves out keywords nobody carries,
 * unless picked: every pick is drawn, since its chip is what takes it off.
 */
export const keywordChips = (
    values: readonly Facet["values"][number][],
    carried: readonly KeywordOnCarriers[],
    reach: KeywordsOn | "items",
    isPicked: (tagId: string) => boolean
): KeywordChip[] => {
    if (reach === "items") return [...values];

    const notes = new Map(carried.map(({ tagId, note }) => [tagId, note]));
    const listed = new Set(values.map((value) => value.tagId));

    return [
        ...values
            .filter(({ tagId }) => reach === "anywhere" || notes.has(tagId) || isPicked(tagId))
            .map(({ tagId, name, private: own, uses }) => ({
                tagId,
                name,
                private: own,
                uses: reach === "anywhere" ? uses : undefined,
                note: notes.get(tagId),
            })),
        ...carried
            .filter(({ tagId }) => !listed.has(tagId))
            .slice(0, CARRIED_CHIPS)
            .map(({ tagId, name, private: own, note }) => ({ tagId, name, private: own, note })),
    ];
};
