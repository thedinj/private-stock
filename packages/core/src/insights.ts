import type {
    InsightKeywordEntry,
    InsightKeywordLists,
    InsightKeywordStat,
    InsightNetwork,
    InsightPair,
    InsightPairStat,
    InsightPerformerFigures,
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

/** A smoothed average at or below this is "rated low". */
export const INSIGHT_LOW_SCORE = 2;

/**
 * "Maybe a favourite?": at least this many videos rated 4-5★, and at least this share of the
 * ones rated. Counts rather than an average, set from the production library (2026-12-01): its
 * owner gives 4-5★ to about a fifth of what they rate, so no performer's smoothed average
 * reached 4★ and the card it replaced was always empty. Half of their favourites have three
 * 4-5★ videos or fewer, so four is more than most favourites show; the share keeps out someone
 * with four good videos among forty.
 */
export const INSIGHT_MAYBE_FAVORITE_MIN = 4;
export const INSIGHT_MAYBE_FAVORITE_SHARE = 0.25;

/**
 * "Hit and miss": at least this many rated, and at least this share at each end -- 4-5★ and
 * 1-2★. Two large camps rather than a wide spread, so a graded range is not divisive. Favourites
 * are left out: everything of theirs is kept and the duds rated down, which made half the
 * favourites look hit and miss on the production library. Six performers qualified there.
 */
export const INSIGHT_HIT_MISS_MIN_RATED = 8;
export const INSIGHT_HIT_MISS_SHARE = 0.3;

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

/** "Together most often" counts a pair once they share this many videos the person can see. */
export const INSIGHT_PAIR_MIN_ITEMS = 3;

/**
 * "Stars collide" also takes a pair of anybody rated well together: at least this many shared
 * videos at 4-5★, and at least this share of the shared ones rated. Counts, as "Maybe a
 * favourite?" counts, because a pair's rated videos are few -- three to seven on the production
 * library (2026-12-01) -- and a smoothed average pulled every one of them to the owner's mean of
 * 2.85: seven shared videos all rated 4-5★ scored 3.95 and missed the 4★ the card asked.
 */
export const INSIGHT_PAIR_HIGH_MIN = 3;
export const INSIGHT_PAIR_HIGH_SHARE = 0.5;

/** A keyword's videos need this many ratings before they are ranked: a keyword is broad. */
export const INSIGHT_KEYWORD_MIN_RATED = 5;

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
 * The same for "Hot right now", over `INSIGHT_HOT_DAYS`. Only what carries a date. A video counts
 * once however often it was watched -- `lastViewedAt` keeps only the latest -- which measures how
 * much of them you are watching rather than how often you replay one. A 4-5★ rating or a heart
 * given in the window scores on top, by the date of the one that stands (`ratedAt`,
 * `favoritedAt`, since 2026-12-01); ratings from before then are dated by the row's last change,
 * and the bulk of them fell long outside the window.
 */
export const INSIGHT_HOT_POINTS = {
    recentWatched: 1,
    recentClips: 3,
    recentCaptures: 1,
    recentListed: 2,
    recentRatedHigh: 1,
    recentHearted: 2,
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
    ratedLow: stat.ratedLow,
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
    recentRatedHigh: stat.recentRatedHigh,
    recentHearted: stat.recentHearted,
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

const high = (stat: Pick<InsightTagStat, "rated4" | "rated5">): number => stat.rated4 + stat.rated5;

/** Whether a performer's ratings would put them on "Maybe a favourite?", hearted or not. */
const maybeFavorite = (stat: InsightTagStat): boolean =>
    high(stat) >= INSIGHT_MAYBE_FAVORITE_MIN &&
    high(stat) >= stat.rated * INSIGHT_MAYBE_FAVORITE_SHARE;

/**
 * The performers "Stars collide" calls stars: the person's favourites, and anyone whose ratings
 * would put them on "Maybe a favourite?" -- the strongest pair on the production library was a
 * favourite with somebody not hearted yet.
 */
export const starPerformers = (stats: InsightTagStat[]): Set<string> =>
    new Set(stats.filter((stat) => stat.favorite || maybeFavorite(stat)).map((s) => s.tagId));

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
    const smallerCamp = (stat: InsightTagStat): number =>
        Math.min(high(stat), stat.ratedLow) / stat.rated;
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
            (stat) => !stat.favorite && maybeFavorite(stat),
            (a, b) => high(b) - high(a) || high(b) / b.rated - high(a) / a.rated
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
        hitAndMiss: top(
            stats,
            (stat) =>
                !stat.favorite &&
                stat.rated >= INSIGHT_HIT_MISS_MIN_RATED &&
                high(stat) >= stat.rated * INSIGHT_HIT_MISS_SHARE &&
                stat.ratedLow >= stat.rated * INSIGHT_HIT_MISS_SHARE,
            (a, b) => smallerCamp(b) - smallerCamp(a) || b.rated - a.rated
        ),
    };
};

/**
 * "Stars collide": two of the person's stars (`starPerformers`) on the same videos, however
 * those are rated -- two people they like who do not work together is worth seeing too -- and
 * any other pair rated well together (`INSIGHT_PAIR_HIGH_MIN`, `INSIGHT_PAIR_HIGH_SHARE`). One
 * card, because on the production library five of the six pairs rated well together were two
 * stars already. Most shared 4-5★ videos first, then most shared.
 *
 * `names` resolves the ids; a pair one of whose names is missing (a tag gone between the two
 * reads) is left out.
 */
export const pairInsights = (
    pairs: InsightPairStat[],
    names: Map<string, string>,
    stars: Set<string>
): InsightPair[] =>
    pairs
        .filter(
            (pair) =>
                (stars.has(pair.a) && stars.has(pair.b)) ||
                (pair.high >= INSIGHT_PAIR_HIGH_MIN &&
                    pair.high >= pair.rated * INSIGHT_PAIR_HIGH_SHARE)
        )
        .flatMap((pair) => {
            const a = names.get(pair.a);
            const b = names.get(pair.b);

            return a && b ? [pairOf(pair, a, b)] : [];
        })
        .sort(
            (x, y) =>
                y.high - x.high ||
                y.videos - x.videos ||
                `${x.a.name} ${x.b.name}`.localeCompare(`${y.a.name} ${y.b.name}`)
        )
        .slice(0, INSIGHT_LIST_KEEP);

const pairOf = (pair: InsightPairStat, a: string, b: string): InsightPair => ({
    a: { tagId: pair.a, name: a },
    b: { tagId: pair.b, name: b },
    videos: pair.videos,
    rated: pair.rated,
    high: pair.high,
    average: pair.rated > 0 ? pair.ratingSum / pair.rated : null,
});

/**
 * Performers who appear together most, however they are rated: how the library is put
 * together rather than taste, which is what `pairInsights` is for. Ties go to the pair with
 * more of its videos rated, then by name.
 */
export const frequentPairs = (
    pairs: InsightPairStat[],
    names: Map<string, string>
): InsightPair[] =>
    pairs
        .filter((pair) => pair.videos >= INSIGHT_PAIR_MIN_ITEMS)
        .flatMap((pair) => {
            const a = names.get(pair.a);
            const b = names.get(pair.b);

            return a && b ? [pairOf(pair, a, b)] : [];
        })
        .sort(
            (x, y) =>
                y.videos - x.videos ||
                y.rated - x.rated ||
                `${x.a.name} ${x.b.name}`.localeCompare(`${y.a.name} ${y.b.name}`)
        )
        .slice(0, INSIGHT_LIST_KEEP);

/**
 * Keywords by the person's ratings of the videos that carry them, against their own average.
 *
 * The same smoothed average as a performer's, ranked rather than cut at a fixed number of stars:
 * a keyword is broad, so few reach 4★ or fall to 2★, and "above or below what you usually give"
 * is the question that still has an answer. Needs `INSIGHT_KEYWORD_MIN_RATED` ratings.
 */
export const keywordInsightLists = (
    stats: InsightKeywordStat[],
    mean: number | null
): InsightKeywordLists => {
    if (mean === null) return { above: [], below: [] };

    const scored = stats.flatMap((stat): InsightKeywordEntry[] =>
        stat.rated < INSIGHT_KEYWORD_MIN_RATED
            ? []
            : [
                  {
                      tagId: stat.tagId,
                      name: stat.name,
                      videos: stat.videos,
                      rated: stat.rated,
                      average: stat.ratingSum / stat.rated,
                      score:
                          (stat.ratingSum + INSIGHT_PRIOR_WEIGHT * mean) /
                          (stat.rated + INSIGHT_PRIOR_WEIGHT),
                  },
              ]
    );
    const byName = (a: InsightKeywordEntry, b: InsightKeywordEntry): number =>
        a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

    return {
        above: scored
            .filter((entry) => entry.score > mean)
            .sort((a, b) => b.score - a.score || byName(a, b))
            .slice(0, INSIGHT_LIST_KEEP),
        below: scored
            .filter((entry) => entry.score < mean)
            .sort((a, b) => a.score - b.score || byName(a, b))
            .slice(0, INSIGHT_LIST_KEEP),
    };
};

// --- The charts (§14i "At a glance") --------------------------------------------------------------

/**
 * Performers kept for the charts, most videos first. The quadrant, the fingerprints and the
 * treemap draw from the one list; a room with more performers than this keeps the ones with the
 * most videos, which are the ones those charts are about.
 */
export const INSIGHT_FIGURES_KEEP = 400;

/** The taste quadrant plots a performer with at least this many videos, this many rated. */
export const INSIGHT_QUADRANT_MIN_VIDEOS = 5;

/** A rating fingerprint needs this many rated videos to have a shape. */
export const INSIGHT_FINGERPRINT_MIN_RATED = 5;

/** The treemap's tiles: the performers with the most videos; the rest are "everyone else". */
export const INSIGHT_TREEMAP_TILES = 30;

/** The co-star network: at most this many performers, joined by pairs sharing this many videos. */
export const INSIGHT_NETWORK_NODES = 40;
export const INSIGHT_NETWORK_MIN_SHARED = 2;

/** The performers the charts draw, most videos first, and every performer's videos summed. */
export const performerFigures = (stats: InsightTagStat[]): InsightPerformerFigures => ({
    top: stats
        .filter((stat) => stat.videos > 0)
        .sort((a, b) => b.videos - a.videos || byName(a, b))
        .slice(0, INSIGHT_FIGURES_KEEP)
        .map((stat) => ({
            tagId: stat.tagId,
            name: stat.name,
            favorite: stat.favorite,
            videos: stat.videos,
            ratings: [stat.rated1, stat.rated2, stat.rated3, stat.rated4, stat.rated5],
        })),
    totalVideos: stats.reduce((total, stat) => total + stat.videos, 0),
});

/**
 * Where a performer sits against the person's own ratings, for the treemap's colour: their
 * smoothed average (`smoothedRating`) above or below the person's mean by more than a quarter of
 * a star, near it, or null with too few rated to say.
 */
export const tasteBand = (
    ratings: readonly number[],
    mean: number | null
): "above" | "near" | "below" | null => {
    const rated = ratings.reduce((total, n) => total + n, 0);
    const ratingSum = ratings.reduce((total, n, index) => total + n * (index + 1), 0);

    if (mean === null) return null;

    const score = smoothedRating({ rated, ratingSum }, mean);

    if (score === null) return null;
    if (score > mean + 0.25) return "above";
    if (score < mean - 0.25) return "below";

    return "near";
};

/**
 * The co-star network: which performers, which pairs, and where each is drawn.
 *
 * Pairs sharing `INSIGHT_NETWORK_MIN_SHARED` videos or more, strongest first -- two stars, then
 * one, then none, and more shared videos before fewer -- each bringing its two performers in
 * until there are `INSIGHT_NETWORK_NODES`. Every qualifying pair between the chosen is drawn.
 *
 * Placed here, once a pass, rather than on the page: a force layout is a few hundred rounds of
 * arithmetic, and the page should draw, not compute (§14i). Deterministic -- the same figures
 * give the same picture -- so the network does not rearrange itself on every pass.
 */
export const coStarNetwork = (
    pairs: InsightPairStat[],
    stats: InsightTagStat[],
    stars: Set<string>
): InsightNetwork => {
    const byId = new Map(stats.map((stat) => [stat.tagId, stat]));
    const starsIn = (pair: InsightPairStat): number =>
        Number(stars.has(pair.a)) + Number(stars.has(pair.b));
    const candidates = pairs
        .filter(
            (pair) =>
                pair.videos >= INSIGHT_NETWORK_MIN_SHARED && byId.has(pair.a) && byId.has(pair.b)
        )
        .sort(
            (x, y) =>
                starsIn(y) - starsIn(x) ||
                y.videos - x.videos ||
                `${x.a}:${x.b}`.localeCompare(`${y.a}:${y.b}`)
        );
    const chosen = new Set<string>();

    for (const pair of candidates) {
        const adds = Number(!chosen.has(pair.a)) + Number(!chosen.has(pair.b));

        if (chosen.size + adds > INSIGHT_NETWORK_NODES) continue;

        chosen.add(pair.a);
        chosen.add(pair.b);

        if (chosen.size === INSIGHT_NETWORK_NODES) break;
    }

    const ids = [...chosen].sort(
        (a, b) => (byId.get(b)?.videos ?? 0) - (byId.get(a)?.videos ?? 0) || a.localeCompare(b)
    );
    const edges = candidates
        .filter((pair) => chosen.has(pair.a) && chosen.has(pair.b))
        .map((pair) => ({ a: pair.a, b: pair.b, videos: pair.videos }));
    const placed = forceLayout(ids, edges);

    return {
        nodes: ids.map((tagId, index) => {
            const stat = byId.get(tagId);

            return {
                tagId,
                name: stat?.name ?? "",
                star: stars.has(tagId),
                videos: stat?.videos ?? 0,
                x: placed[index]?.x ?? 0.5,
                y: placed[index]?.y ?? 0.5,
            };
        }),
        edges,
    };
};

/**
 * Fruchterman-Reingold on the unit square, started from a circle in the given order so it is
 * deterministic, with a pull to the centre so separate clusters stay in frame. Edges pull by the
 * log of what they share. Scaled afterwards to fill 0.06-0.94 on both axes.
 */
const forceLayout = (
    ids: string[],
    edges: { a: string; b: string; videos: number }[]
): { x: number; y: number }[] => {
    const n = ids.length;

    if (n === 0) return [];
    if (n === 1) return [{ x: 0.5, y: 0.5 }];

    const index = new Map(ids.map((id, i) => [id, i]));
    const points = ids.map((_, i) => ({
        x: 0.5 + 0.35 * Math.cos((2 * Math.PI * i) / n),
        y: 0.5 + 0.35 * Math.sin((2 * Math.PI * i) / n),
    }));
    const k = Math.sqrt(1 / n);
    const rounds = 300;

    for (let round = 0; round < rounds; round++) {
        const heat = 0.1 * (1 - round / rounds);
        const moves = points.map(() => ({ x: 0, y: 0 }));

        for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
                const dx = points[i]!.x - points[j]!.x;
                const dy = points[i]!.y - points[j]!.y;
                const d = Math.max(Math.hypot(dx, dy), 0.001);
                const push = (k * k) / d;

                moves[i]!.x += (dx / d) * push;
                moves[i]!.y += (dy / d) * push;
                moves[j]!.x -= (dx / d) * push;
                moves[j]!.y -= (dy / d) * push;
            }
        }

        for (const edge of edges) {
            const i = index.get(edge.a)!;
            const j = index.get(edge.b)!;
            const dx = points[i]!.x - points[j]!.x;
            const dy = points[i]!.y - points[j]!.y;
            const d = Math.max(Math.hypot(dx, dy), 0.001);
            const pull = ((d * d) / k) * Math.log2(1 + edge.videos);

            moves[i]!.x -= (dx / d) * pull;
            moves[i]!.y -= (dy / d) * pull;
            moves[j]!.x += (dx / d) * pull;
            moves[j]!.y += (dy / d) * pull;
        }

        points.forEach((point, i) => {
            const move = moves[i]!;

            move.x += (0.5 - point.x) * 0.5;
            move.y += (0.5 - point.y) * 0.5;

            const length = Math.max(Math.hypot(move.x, move.y), 0.000_001);
            const step = Math.min(length, heat);

            point.x += (move.x / length) * step;
            point.y += (move.y / length) * step;
        });
    }

    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const scale = (value: number, low: number, high: number): number =>
        high - low < 1e-9 ? 0.5 : 0.06 + ((value - low) / (high - low)) * 0.88;
    const [minX, maxX, minY, maxY] = [
        Math.min(...xs),
        Math.max(...xs),
        Math.min(...ys),
        Math.max(...ys),
    ];

    return points.map((point) => ({
        x: Math.round(scale(point.x, minX, maxX) * 1000) / 1000,
        y: Math.round(scale(point.y, minY, maxY) * 1000) / 1000,
    }));
};
