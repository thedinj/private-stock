/**
 * Which three pictures head a tag's page (§6 "A tag's prints").
 *
 * The prints lean towards what the viewer has picked out -- their stills, clips and loved items --
 * without ever being only that: one of the three is always something they have not picked, and the
 * fewer picks a tag has, the more often the other two give way as well, so a lone still does not
 * greet somebody every day.
 */

/** How many prints a page shows. */
export const TAG_PRINTS = 3;

/** How likely each kind of pick is to be drawn over another. */
export const PRINT_WEIGHTS = { still: 3, clip: 2, loved: 1 } as const;

export interface PrintPick {
    mediaId: string;
    source: keyof typeof PRINT_WEIGHTS;
}

/** A print drawn: the pick it shows, or null for an item nobody picked out. */
export interface DrawnPrint<P extends PrintPick> {
    mediaId: string;
    pick: P | null;
}

/**
 * The odds of drawing from a pool of `count` rather than from everything else: a third for one,
 * three in five for three, five in six for ten.
 */
export const printLean = (count: number): number => count / (count + 2);

/** One of these by weight. The list is never empty. */
const weighted = <T>(from: readonly T[], weight: (each: T) => number, random: () => number): T => {
    let left = random() * from.reduce((sum, each) => sum + weight(each), 0);

    for (const each of from) {
        left -= weight(each);
        if (left < 0) return each;
    }

    return from[from.length - 1]!;
};

/**
 * Two lists of items as one, each kept in its own order, `first` drawn from with these odds while
 * both last. An item in both is listed once.
 */
export const minglePrints = (
    first: readonly string[],
    second: readonly string[],
    odds: number,
    random: () => number
): string[] => {
    const queues: [string[], string[]] = [[...first], [...second]];
    const out = new Set<string>();

    while (queues[0].length + queues[1].length > 0) {
        const from = queues[0].length > 0 && random() < odds ? queues[0] : queues[1];

        out.add((from.length > 0 ? from : queues[0]).shift()!);
    }

    return [...out];
};

/**
 * Up to three ids, the middle one first, then the side that leans to the picked, by weight, then
 * the side that never does while there is anything else. `others` is in the order to use it, and
 * may hold picked ids, which are left out of it here.
 */
export const drawLeaning = (
    picked: ReadonlyMap<string, number>,
    others: readonly string[],
    random: () => number
): string[] => {
    const left = new Map(picked);
    const rest = others.filter((id) => !picked.has(id));
    const fromPicked = (): string | undefined => {
        if (left.size === 0) return undefined;

        const [id] = weighted([...left], ([, weight]) => weight, random);

        left.delete(id);

        return id;
    };
    const leaning = (): string | undefined =>
        random() < printLean(left.size)
            ? (fromPicked() ?? rest.shift())
            : (rest.shift() ?? fromPicked());

    // In turn: each draw changes what the next has to draw from.
    const middle = leaning();
    const side = leaning();
    const wildcard = rest.shift() ?? fromPicked();

    return [middle, side, wildcard].filter((id) => id !== undefined);
};

/**
 * `drawLeaning` over a tag's items, each with the pick it shows. By item first, at its best pick's
 * weight: twenty stills of one video are one item.
 */
export const drawPrints = <P extends PrintPick>(
    picks: readonly P[],
    others: readonly string[],
    random: () => number
): DrawnPrint<P>[] => {
    const picked = new Map<string, P[]>();

    for (const pick of picks) {
        picked.set(pick.mediaId, [...(picked.get(pick.mediaId) ?? []), pick]);
    }

    const weightOf = (pick: P): number => PRINT_WEIGHTS[pick.source];
    const best = new Map(
        [...picked].map(([id, theirs]) => [id, Math.max(...theirs.map(weightOf))])
    );

    return drawLeaning(best, others, random).map((mediaId) => {
        const theirs = picked.get(mediaId);

        return { mediaId, pick: theirs ? weighted(theirs, weightOf, random) : null };
    });
};

/** `drawPrints`' order as the page lays them out, left to right; `flip` swaps the sides. */
export const arrangePrints = <T>(prints: readonly T[], flip: boolean): T[] => {
    const [middle, ...sides] = prints;

    if (middle === undefined) return [];

    const [left, right] = flip ? [sides[1], sides[0]] : [sides[0], sides[1]];

    return [left, middle, right].filter((print): print is T & {} => print !== undefined);
};

/** Two frames of one video nearer than this look like the same print twice. */
export const printGap = (durationMs: number | null): number =>
    Math.max(5_000, (durationMs ?? 0) * 0.05);
