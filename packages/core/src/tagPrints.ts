/**
 * Which three pictures head a tag's page (§6 "A tag's prints").
 *
 * The prints lean towards what the viewer has picked out -- their stills, clips and loved items --
 * without ever being only that: one of the three is always something they have not picked, and the
 * fewer picks a tag has, the more often the other two give way as well, so a lone still does not
 * greet somebody every day.
 */

import { PathSafetyError } from "./errors.js";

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
    random: () => number,
    /** Picked ones that were left out of `picked`, which still lean the draw towards the rest. */
    unlisted = 0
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
        random() < printLean(left.size + unlisted)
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
    random: () => number,
    unlisted = 0
): DrawnPrint<P>[] => {
    const picked = new Map<string, P[]>();

    for (const pick of picks) {
        picked.set(pick.mediaId, [...(picked.get(pick.mediaId) ?? []), pick]);
    }

    const weightOf = (pick: P): number => PRINT_WEIGHTS[pick.source];
    const best = new Map(
        [...picked].map(([id, theirs]) => [id, Math.max(...theirs.map(weightOf))])
    );

    return drawLeaning(best, others, random, unlisted).map((mediaId) => {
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

/**
 * Frames read ahead of time (§6 "Prints are read ahead"): for each performer a few confirmed
 * faces, and every clip's opening, so a tag's page shows them without waiting for the disk.
 */

/** How many faces of a performer's are kept ready. */
export const PRINT_POOL = 6;

/** How many of those are, by choice, from items somebody loves; the rest from anything else. */
const POOL_LOVED = 3;

/** How wide a frame is read for a print, and for the dialogue that frames a tag's picture. */
export const STILL_WIDTH = 1280;

/** The least of the frame's height a face fills to be printed for its own sake. */
export const PRINT_MIN_FACE = 0.15;

const DAY_MS = 24 * 60 * 60 * 1000;

/** A performer's pool changes one face on one day of this many. */
const SWAP_DAYS = 7;

export type PrintFrameKind = "face" | "clip";

/** Where a frame's file lives under `dataDir`. Built only from an id this app minted. */
export const printFrameRelPath = (
    mediaId: string,
    kind: PrintFrameKind,
    foundAtMs: number
): string => {
    if (!/^[A-Za-z0-9-]{8,64}$/.test(mediaId) || !Number.isInteger(foundAtMs) || foundAtMs < 0) {
        throw new PathSafetyError(`Not a moment of an item: "${mediaId}" at ${foundAtMs}`);
    }

    return `prints/${mediaId.slice(0, 2)}/${mediaId}-${kind}-${foundAtMs}.webp`;
};

export interface PoolFace {
    mediaId: string;
    atMs: number;
    durationMs: number | null;
    /** On an item somebody loves. */
    loved: boolean;
    /** When its frame was read, in epoch ms; null while it has not been. */
    readyAt: number | null;
}

/**
 * What a performer's pool needs: the faces to read next, and the ones to let go once one has been.
 *
 * A pool short of `PRINT_POOL` is filled. A full one swaps its oldest face for a new one, on one
 * day in seven that differs from performer to performer, so a night's work stays small. Different
 * items come before a second moment of one, and moments of one item are kept well apart.
 */
export const planPrintPool = <F extends PoolFace>(
    tagId: string,
    faces: readonly F[],
    now: number,
    random: () => number
): { add: F[]; drop: F[] } => {
    const ready = faces.filter((face) => face.readyAt !== null);
    const oldest = [...ready].sort((a, b) => a.readyAt! - b.readyAt!);
    const slot = [...tagId].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % SWAP_DAYS;
    const swapping =
        ready.length >= PRINT_POOL &&
        Math.floor(now / DAY_MS) % SWAP_DAYS === slot &&
        now - oldest[oldest.length - 1]!.readyAt! > DAY_MS;

    if (ready.length >= PRINT_POOL && !swapping) return { add: [], drop: [] };

    const drop = swapping ? oldest.slice(0, ready.length - PRINT_POOL + 1) : [];
    const kept: F[] = ready.filter((face) => !drop.includes(face));
    const left = faces
        .filter((face) => face.readyAt === null)
        .map((face) => ({ face, order: random() }))
        .sort((a, b) => a.order - b.order)
        .map(({ face }) => face);
    const add: F[] = [];

    while (kept.length < PRINT_POOL) {
        const ofItem = (id: string): F[] => kept.filter((face) => face.mediaId === id);
        const wantLoved = kept.filter((face) => face.loved).length < POOL_LOVED;
        let next: F | undefined;
        let cost = Infinity;

        for (const face of left) {
            const beside = ofItem(face.mediaId);
            const gap = printGap(face.durationMs);

            // Also passes over the ones already taken, which are no distance from themselves.
            if (beside.some((other) => Math.abs(other.atMs - face.atMs) < gap)) continue;

            const each = beside.length * 2 + (face.loved === wantLoved ? 0 : 1);

            if (each < cost) {
                next = face;
                cost = each;
            }
        }

        if (!next) break;

        kept.push(next);
        add.push(next);
    }

    return { add, drop: add.length > 0 ? drop : [] };
};
