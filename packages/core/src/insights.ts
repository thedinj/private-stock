import type { InsightTagEntry, InsightTagLists, InsightTagStat } from "./schemas/insights.js";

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

/** A favourite with this many items or fewer is in short supply. */
export const INSIGHT_FEW_ITEMS = 5;

/** A favourite unwatched for this long has gone cold. */
export const INSIGHT_COLD_DAYS = 180;

/** Watched this many times without a rating is worth a rating. */
export const INSIGHT_WATCHED_OFTEN = 3;

/** Added this long ago and never watched. */
export const INSIGHT_NEVER_OPENED_DAYS = 365;

/** Entries kept per list: enough to stay full after a few are put away. */
export const INSIGHT_LIST_KEEP = 40;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The smoothed average, or null below the minimum. */
export const smoothedRating = (stat: InsightTagStat, mean: number): number | null =>
    stat.rated < INSIGHT_MIN_RATED
        ? null
        : (stat.ratingSum + INSIGHT_PRIOR_WEIGHT * mean) / (stat.rated + INSIGHT_PRIOR_WEIGHT);

const entryOf = (stat: InsightTagStat): InsightTagEntry => ({
    tagId: stat.tagId,
    name: stat.name,
    favorite: stat.favorite,
    items: stat.items,
    rated: stat.rated,
    average: stat.rated > 0 ? stat.ratingSum / stat.rated : null,
    unwatched: stat.unwatched,
    lastViewedAt: stat.lastViewedAt,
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

    return {
        ratedNotFavorite: top(
            stats,
            (stat) => !stat.favorite && score(stat) >= INSIGHT_HIGH_SCORE,
            (a, b) => score(b) - score(a)
        ),
        favoritesFew: top(
            stats,
            (stat) => stat.favorite && stat.items <= INSIGHT_FEW_ITEMS,
            (a, b) => a.items - b.items
        ),
        favoritesCold: top(
            stats,
            (stat) => stat.favorite && viewedAt(stat) < coldBefore,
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
    };
};
