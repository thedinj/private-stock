import type {
    InsightPair,
    InsightPairStat,
    InsightTagEntry,
    InsightTagLists,
    InsightTagStat,
} from "./schemas/insights.js";

/**
 * The taste lists of Insights (§14i), worked out from one person's per-tag figures.
 *
 * Pure, so the rules are tested without a database. The thresholds are provisional: they were
 * left for the page's design round on purpose (2026-11-30), and each card states the one it uses,
 * so changing a number here changes what the page says too.
 */

/** Ratings a tag needs before its average says anything: one 5★ item is not a taste. */
export const INSIGHT_MIN_RATED = 3;

/**
 * How many of the person's average ratings a tag's own ratings are weighed against.
 *
 * A smoothed average, `(sum + k·mean) / (rated + k)`: a tag with three 5★ items ranks below one
 * with twenty, and a person who rates everything 4 is measured against their own 4. Still only
 * arithmetic on what they said -- nothing here guesses at an item they have not rated.
 */
export const INSIGHT_PRIOR_WEIGHT = 3;

/** A smoothed average at or above this is "rated highly"; at or below `LOW`, "rated low". */
export const INSIGHT_HIGH_SCORE = 4;
export const INSIGHT_LOW_SCORE = 2;

/** A favourite with this many videos or fewer is in short supply. */
export const INSIGHT_FEW_ITEMS = 5;

/** A favourite unwatched for this long has gone cold. */
export const INSIGHT_COLD_DAYS = 180;

/** Watched this many times without a rating is worth a rating. */
export const INSIGHT_WATCHED_OFTEN = 3;

/** Added this long ago and never watched. */
export const INSIGHT_NEVER_OPENED_DAYS = 365;

/** "Barely rated": at least this many videos, and under this share of them rated. */
export const INSIGHT_BARELY_MIN_ITEMS = 10;
export const INSIGHT_BARELY_SHARE = 0.25;

/** A pair counts once they share this many videos the person can see. */
export const INSIGHT_PAIR_MIN_ITEMS = 3;

/** Items kept per item list: the strip shows five, and a few spare cover hidden or gone ones. */
export const INSIGHT_STRIP_KEEP = 8;

/** Entries kept per list: enough to stay full after a few are put away. */
export const INSIGHT_LIST_KEEP = 40;

/** "Hot right now" looks this far back. */
export const INSIGHT_HOT_DAYS = 30;

/**
 * What each thing a person did with a performer's videos is worth to "Most beloved" (§14i).
 *
 * Effort rather than an average, so it asks something "rated highly" does not: who you have
 * put the most into. Only 4-5★ ratings score, so a performer with two hundred middling videos
 * does not win on volume. Clips weigh most of the dated work -- nobody cuts a clip of someone
 * they do not care about. Hearting the performer scores nothing: it is shown beside the name, and
 * scoring it would only hand the list back as your favourites.
 */
export const INSIGHT_BELOVED_POINTS = {
    rated5: 3,
    rated4: 1,
    hearted: 2,
    clips: 2,
    captures: 1,
    listed: 1,
} as const;

/**
 * The same for "Hot right now", over `INSIGHT_HOT_DAYS`. Only what carries a date: a rating has
 * none, so it cannot say when you were into someone. A video counts once however often it was
 * watched -- `lastViewedAt` keeps only the latest -- which measures how much of them you are
 * watching rather than how often you replay one.
 */
export const INSIGHT_HOT_POINTS = {
    recentWatched: 1,
    recentClips: 3,
    recentCaptures: 1,
    recentListed: 2,
} as const;

/** Points a performer needs to be on each list, so one stray clip is not a passion. */
export const INSIGHT_BELOVED_MIN = 5;
export const INSIGHT_HOT_MIN = 3;

/** "Hot right now" marks anyone outside this many of the most beloved as new. */
export const INSIGHT_RISING_OUTSIDE = 20;

type Affection = Pick<
    InsightTagStat,
    keyof typeof INSIGHT_BELOVED_POINTS | keyof typeof INSIGHT_HOT_POINTS
>;

const points = <K extends keyof Affection>(stat: Affection, weights: Record<K, number>): number =>
    (Object.keys(weights) as K[]).reduce((total, key) => total + stat[key] * weights[key], 0);

export const belovedScore = (stat: Affection): number => points(stat, INSIGHT_BELOVED_POINTS);
export const hotScore = (stat: Affection): number => points(stat, INSIGHT_HOT_POINTS);

const DAY_MS = 24 * 60 * 60 * 1000;

/** The smoothed average, or null below the minimum. */
export const smoothedRating = (
    stat: { rated: number; ratingSum: number },
    mean: number
): number | null =>
    stat.rated < INSIGHT_MIN_RATED
        ? null
        : (stat.ratingSum + INSIGHT_PRIOR_WEIGHT * mean) / (stat.rated + INSIGHT_PRIOR_WEIGHT);

const entryOf = (stat: InsightTagStat): InsightTagEntry => ({
    tagId: stat.tagId,
    name: stat.name,
    favorite: stat.favorite,
    videos: stat.videos,
    rated: stat.rated,
    average: stat.rated > 0 ? stat.ratingSum / stat.rated : null,
    unwatched: stat.unwatched,
    rated5: stat.rated5,
    rated4: stat.rated4,
    hearted: stat.hearted,
    clips: stat.clips,
    captures: stat.captures,
    listed: stat.listed,
    recentWatched: stat.recentWatched,
    recentClips: stat.recentClips,
    recentCaptures: stat.recentCaptures,
    recentListed: stat.recentListed,
    beloved: belovedScore(stat),
    hot: hotScore(stat),
    rising: false,
    lastViewedAt: stat.lastViewedAt,
    mentions: stat.mentions,
});

const byName = (a: InsightTagStat, b: InsightTagStat): number =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

const top = (
    stats: InsightTagStat[],
    keep: (stat: InsightTagStat) => boolean,
    order: (a: InsightTagStat, b: InsightTagStat) => number
): InsightTagEntry[] =>
    stats
        .filter(keep)
        .sort((a, b) => order(a, b) || byName(a, b))
        .slice(0, INSIGHT_LIST_KEEP)
        .map(entryOf);

/**
 * Every list for one facet.
 *
 * `mean` is the person's average rating across the room, or null when they have rated nothing
 * there -- in which case there is no taste to describe and the rating lists are empty.
 * SQLite datetimes (`YYYY-MM-DD HH:MM:SS`, UTC) compare as text, and are read as UTC here.
 */
export const tagInsightLists = (
    stats: InsightTagStat[],
    mean: number | null,
    now: Date
): InsightTagLists => {
    const scores = new Map<string, number>();

    if (mean !== null) {
        for (const stat of stats) {
            const score = smoothedRating(stat, mean);

            if (score !== null) scores.set(stat.tagId, score);
        }
    }

    const score = (stat: InsightTagStat): number => scores.get(stat.tagId) ?? Number.NaN;
    const coldBefore = now.getTime() - INSIGHT_COLD_DAYS * DAY_MS;
    const viewedAt = (stat: InsightTagStat): number =>
        stat.lastViewedAt === null ? 0 : Date.parse(`${stat.lastViewedAt.replace(" ", "T")}Z`);
    const beloved = top(
        stats,
        (stat) => belovedScore(stat) >= INSIGHT_BELOVED_MIN,
        (a, b) => belovedScore(b) - belovedScore(a)
    );
    // Ranked before anything is put away, so dismissing someone from "beloved" does not make
    // them new on "hot".
    const mostBeloved = new Set(beloved.slice(0, INSIGHT_RISING_OUTSIDE).map((e) => e.tagId));

    return {
        ratedNotFavorite: top(
            stats,
            (stat) => !stat.favorite && score(stat) >= INSIGHT_HIGH_SCORE,
            (a, b) => score(b) - score(a)
        ),
        favoritesFew: top(
            stats,
            (stat) => stat.favorite && stat.videos <= INSIGHT_FEW_ITEMS,
            (a, b) => a.videos - b.videos
        ),
        favoritesCold: top(
            stats,
            (stat) => stat.favorite && stat.videos > 0 && viewedAt(stat) < coldBefore,
            (a, b) => viewedAt(a) - viewedAt(b)
        ),
        favoritesUnwatched: top(
            stats,
            (stat) => stat.favorite && stat.unwatched > 0,
            (a, b) => b.unwatched - a.unwatched
        ),
        lowRated: top(
            stats,
            (stat) => score(stat) <= INSIGHT_LOW_SCORE,
            (a, b) => score(a) - score(b)
        ),
        barelyRated: top(
            stats,
            (stat) =>
                stat.videos >= INSIGHT_BARELY_MIN_ITEMS &&
                stat.rated < stat.videos * INSIGHT_BARELY_SHARE,
            (a, b) => b.videos - b.rated - (a.videos - a.rated)
        ),
        beloved,
        hot: top(
            stats,
            (stat) => hotScore(stat) >= INSIGHT_HOT_MIN,
            (a, b) => hotScore(b) - hotScore(a) || belovedScore(b) - belovedScore(a)
        ).map((entry) => ({ ...entry, rising: !mostBeloved.has(entry.tagId) })),
    };
};

/**
 * Performers who appear together and are rated highly together, best first.
 *
 * The same smoothed average as a single tag's, over the items both carry: a pair is rated
 * highly when what they share is, not when each is apart. `names` resolves the ids; a pair one
 * of whose names is missing (a tag gone between the two reads) is left out.
 */
export const pairInsights = (
    pairs: InsightPairStat[],
    names: Map<string, string>,
    mean: number | null
): InsightPair[] => {
    if (mean === null) return [];

    return pairs
        .filter((pair) => pair.videos >= INSIGHT_PAIR_MIN_ITEMS)
        .flatMap((pair) => {
            const score = smoothedRating(pair, mean);
            const a = names.get(pair.a);
            const b = names.get(pair.b);

            return score !== null && score >= INSIGHT_HIGH_SCORE && a && b
                ? [{ pair, score, a, b }]
                : [];
        })
        .sort((x, y) => y.score - x.score || y.pair.videos - x.pair.videos)
        .slice(0, INSIGHT_LIST_KEEP)
        .map(({ pair, a, b }) => ({
            a: { tagId: pair.a, name: a },
            b: { tagId: pair.b, name: b },
            videos: pair.videos,
            rated: pair.rated,
            average: pair.ratingSum / pair.rated,
        }));
};
