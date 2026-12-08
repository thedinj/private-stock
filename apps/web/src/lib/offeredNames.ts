import type { FaceSearchMatches } from "@private-stock/core";

/** How many names the bar of "Who is this?" offers: a guess, not the list of everybody seen. */
export const NAMES_OFFERED = 5;

export type OfferedName = FaceSearchMatches["likely"][number];

/**
 * The names the bar offers (§5f "Who is this?"): whom the face is already confirmed as, then those
 * on the cards ticked as them, the name on most of those first, then the search's own guesses.
 */
export const offeredNames = (
    likely: FaceSearchMatches["likely"],
    ticked: readonly Pick<FaceSearchMatches["matches"][number], "performers" | "score">[]
): OfferedName[] => {
    const known = new Map(likely.map((tag) => [tag.tagId, tag]));
    const onTicked = new Map<string, { name: string; score: number; cards: number }>();

    for (const { performers, score } of ticked) {
        for (const { tagId, name } of performers) {
            const before = onTicked.get(tagId);

            onTicked.set(tagId, {
                name,
                score: Math.max(score, before?.score ?? -Infinity),
                cards: (before?.cards ?? 0) + 1,
            });
        }
    }

    const fromTicked = [...onTicked]
        .sort(([, a], [, b]) => b.cards - a.cards || b.score - a.score)
        .map(
            ([tagId, { name, score }]): OfferedName =>
                known.get(tagId) ?? { tagId, name, score, here: null }
        );

    const order = [...likely.filter((tag) => tag.here === "confirmed"), ...fromTicked, ...likely];

    return [...new Map(order.map((tag) => [tag.tagId, tag])).values()].slice(0, NAMES_OFFERED);
};
