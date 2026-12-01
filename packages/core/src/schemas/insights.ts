import { z } from "zod";

import { mediaListItemSchema } from "./media.js";

/**
 * Insights (§14i): one person's look at one room, worked out while nobody is using the site and
 * read back as a single row.
 *
 * Descriptive only. Every figure here is a count or an average of what the person has already
 * said or done -- their ratings, hearts, viewing, clips and captures -- and nothing predicts
 * what they would like (§5e).
 *
 * **Taste and viewing count videos; organising and storage count everything** (2026-11-30).
 * A photo is never "watched", so counted beside videos it sat in every unwatched list and pulled
 * every average; tagging and deleting, though, are the same errand for both.
 * Every tag list opens that tag's page or a Library set of its items; the item lists open the
 * items themselves.
 */

/**
 * The taste lists, each a question about the performers (§14i: sources were dropped).
 *
 * - `ratedNotFavorite`: "Maybe a favourite?" -- not one, with several videos you rated 4-5★
 *   and a good share of those you rated (the key is from when it was an average of 4★ or more,
 *   kept so what was put away stays put away).
 * - `favoritesFew`: a favourite with very few items.
 * - `favoritesCold`: a favourite you have not watched in a long time.
 * - `favoritesUnwatched`: a favourite with items you have never watched.
 * - `lowRated`: rated low by you, consistently.
 * - `barelyRated`: many items, few of them rated.
 * - `beloved`: the most of what you did to show you love them, all time -- 4-5★ ratings, hearts,
 *   clips, captures, playlist and reel entries (`belovedScore`).
 * - `hot`: the most of it in the last `INSIGHT_HOT_DAYS` -- videos watched, clips, captures,
 *   additions (`hotScore`).
 * - `hitAndMiss`: not a favourite, with large shares of their videos at both 4-5★ and 1-2★.
 */
export const insightListKinds = [
    "ratedNotFavorite",
    "favoritesFew",
    "favoritesCold",
    "favoritesUnwatched",
    "lowRated",
    "barelyRated",
    "beloved",
    "hot",
    "hitAndMiss",
] as const;
export const insightListKindSchema = z.enum(insightListKinds);
export type InsightListKind = z.infer<typeof insightListKindSchema>;

/**
 * What a person did with a tag's videos, all time and lately: the figures `beloved` and `hot`
 * are scored from. Per library and summable, like every other figure here.
 */
const affectionShape = {
    /** Videos rated 5★, and 4★. */
    rated5: z.number(),
    rated4: z.number(),
    /** Videos hearted. */
    hearted: z.number(),
    /** The person's own clips and captures of the videos. */
    clips: z.number(),
    captures: z.number(),
    /** Entries in the person's playlists, and in their reels by way of a clip. */
    listed: z.number(),
    /** The same, in the last `INSIGHT_HOT_DAYS`; watched is videos last seen in that time. */
    recentWatched: z.number(),
    recentClips: z.number(),
    recentCaptures: z.number(),
    recentListed: z.number(),
    /** Videos given 4-5★, and hearted, in that time (`ratedAt`, `favoritedAt`). */
    recentRatedHigh: z.number(),
    recentHearted: z.number(),
};

/** One tag's figures for one person, as the worker counts them before ranking. */
export const insightTagStatSchema = z.object({
    tagId: z.string(),
    name: z.string(),
    favorite: z.boolean(),
    /** Videos the person can see, and the figures below are of those videos alone. */
    videos: z.number(),
    rated: z.number(),
    ratingSum: z.number(),
    /** Videos rated 1-2★: the far end from `rated4` and `rated5`. */
    ratedLow: z.number(),
    unwatched: z.number(),
    ...affectionShape,
    lastViewedAt: z.string().nullable(),
    /** Files that name it without carrying it (§5b): what Find untagged opens. Photos too. */
    mentions: z.number(),
});
export type InsightTagStat = z.infer<typeof insightTagStatSchema>;

/** One tag on one list. */
export const insightTagEntrySchema = z.object({
    tagId: z.string(),
    name: z.string(),
    favorite: z.boolean(),
    /** Videos the person can see. */
    videos: z.number(),
    /** Of those, how many they rated, and the plain average of those ratings. */
    rated: z.number(),
    average: z.number().nullable(),
    /** Of those, rated 1-2★. */
    ratedLow: z.number(),
    /** Videos never counted as watched. */
    unwatched: z.number(),
    ...affectionShape,
    /** `belovedScore` and `hotScore`, so a card can say what put them there. */
    beloved: z.number(),
    hot: z.number(),
    /** On `hot` only: not among the most beloved, so somebody new. */
    rising: z.boolean(),
    /** The latest view of any of its items, or null for never. */
    lastViewedAt: z.string().nullable(),
    mentions: z.number(),
});
export type InsightTagEntry = z.infer<typeof insightTagEntrySchema>;

const tagListsShape = Object.fromEntries(
    insightListKinds.map((list) => [list, z.array(insightTagEntrySchema)])
) as Record<InsightListKind, z.ZodArray<typeof insightTagEntrySchema>>;

export const insightTagListsSchema = z.object(tagListsShape);
export type InsightTagLists = z.infer<typeof insightTagListsSchema>;

/** Two performers' shared items, as the worker counts them before ranking. */
export const insightPairStatSchema = z.object({
    a: z.string(),
    b: z.string(),
    videos: z.number(),
    rated: z.number(),
    ratingSum: z.number(),
    /** Of the shared videos, rated 4-5★. */
    high: z.number(),
});
export type InsightPairStat = z.infer<typeof insightPairStatSchema>;

/**
 * Two performers who appear together: on `pairs`, "Stars collide" (`pairInsights`); on
 * `frequentPairs`, together most often. `average` is null for a pair with none of its videos
 * rated; `high` is how many of them are rated 4-5★.
 */
export const insightPairSchema = z.object({
    a: z.object({ tagId: z.string(), name: z.string() }),
    b: z.object({ tagId: z.string(), name: z.string() }),
    videos: z.number(),
    rated: z.number(),
    high: z.number(),
    average: z.number().nullable(),
});
export type InsightPair = z.infer<typeof insightPairSchema>;

/** One keyword's ratings for one person, as the worker counts them before ranking. */
export const insightKeywordStatSchema = z.object({
    tagId: z.string(),
    name: z.string(),
    videos: z.number(),
    rated: z.number(),
    ratingSum: z.number(),
});
export type InsightKeywordStat = z.infer<typeof insightKeywordStatSchema>;

/**
 * One keyword on a ratings list: its videos, how many are rated, the plain average, and the
 * smoothed one it is ranked by.
 */
export const insightKeywordEntrySchema = z.object({
    tagId: z.string(),
    name: z.string(),
    videos: z.number(),
    rated: z.number(),
    average: z.number(),
    score: z.number(),
});
export type InsightKeywordEntry = z.infer<typeof insightKeywordEntrySchema>;

/**
 * Keywords by the person's ratings of their videos: `above` their own average, best first, and
 * `below` it, worst first.
 */
export const insightKeywordListsSchema = z.object({
    above: z.array(insightKeywordEntrySchema),
    below: z.array(insightKeywordEntrySchema),
});
export type InsightKeywordLists = z.infer<typeof insightKeywordListsSchema>;

/**
 * The lists of videos, each a count and the first few, in the list's order.
 *
 * - `watchedOftenUnrated`: watched `INSIGHT_WATCHED_OFTEN` times or more, never rated; most first.
 * - `neverOpened`: saved over `INSIGHT_NEVER_OPENED_DAYS` ago by its file's date, never watched;
 *   oldest first.
 * - `largestUnwatched`: never watched, largest first; `bytes` is all of them.
 * - `lovedUnseen`: rated 4★ or more, not seen for `INSIGHT_COLD_DAYS`; longest unseen first.
 */
export const insightItemListKinds = [
    "watchedOftenUnrated",
    "neverOpened",
    "largestUnwatched",
    "lovedUnseen",
] as const;
export const insightItemListKindSchema = z.enum(insightItemListKinds);
export type InsightItemListKind = z.infer<typeof insightItemListKindSchema>;

export const insightItemListSchema = z.object({
    count: z.number(),
    bytes: z.number(),
    mediaIds: z.array(z.string()),
});
export type InsightItemList = z.infer<typeof insightItemListSchema>;

const itemListsShape = Object.fromEntries(
    insightItemListKinds.map((list) => [list, insightItemListSchema])
) as Record<InsightItemListKind, typeof insightItemListSchema>;

const labelledCountSchema = z.object({ key: z.string(), count: z.number() });

export const insightInventorySchema = z.object({
    videos: z.number(),
    images: z.number(),
    /** The person's own clips and captures of items in the room. */
    clips: z.number(),
    captures: z.number(),
    videoDurationMs: z.number(),
    bytes: z.number(),
    libraries: z.array(
        z.object({ rootId: z.string(), label: z.string(), items: z.number(), bytes: z.number() })
    ),
    /** Videos by height: `2160`, `1440`, `1080`, `720`, `sd`, `unknown`. */
    resolutions: z.array(labelledCountSchema),
    orientations: z.array(labelledCountSchema),
    /** Videos by codec, largest first. */
    codecs: z.array(labelledCountSchema),
    /** Videos rated 1 to 5, in that order. */
    ratings: z.array(z.number()).length(5),
    /** Of the videos. */
    coverage: z.object({
        rated: z.number(),
        watched: z.number(),
        withPerformer: z.number(),
    }),
    /**
     * Items per calendar month (`YYYY-MM`) of their file's modified date -- when the file was
     * saved -- oldest first, months with none left out. Not the date the catalogue added them:
     * the first scan added nearly the whole library in one month (2026-12-01).
     */
    savedByMonth: z.array(labelledCountSchema),
    /**
     * Items per year (`YYYY`) of the date their own metadata says they were recorded, oldest
     * first. Only items that carry one; the rest are the inventory's total less these.
     */
    recordedByYear: z.array(labelledCountSchema),
});
export type InsightInventory = z.infer<typeof insightInventorySchema>;

export const insightBacklogSchema = z.object({
    /** Items with no performer at all. */
    noPerformer: z.number(),
    /** Rated 1 or 2 -- the cull. Shown only to someone who may delete. */
    cull: z.object({ items: z.number(), bytes: z.number() }),
});
export type InsightBacklog = z.infer<typeof insightBacklogSchema>;

/** The Review queues, as one line each. Shown only to an administrator. */
export const insightReviewSchema = z.object({
    dupeGroups: z.number(),
    trashItems: z.number(),
    trashBytes: z.number(),
});
export type InsightReview = z.infer<typeof insightReviewSchema>;

/** What the worker stores. Bumping the version makes every stored snapshot stale. */
export const INSIGHT_SNAPSHOT_VERSION = 9;

export const insightSnapshotSchema = z.object({
    version: z.literal(INSIGHT_SNAPSHOT_VERSION),
    inventory: insightInventorySchema,
    tags: z.object({
        performer: insightTagListsSchema,
    }),
    keywords: insightKeywordListsSchema,
    pairs: z.array(insightPairSchema),
    frequentPairs: z.array(insightPairSchema),
    items: z.object(itemListsShape),
    backlog: insightBacklogSchema,
    review: insightReviewSchema.nullable(),
});
export type InsightSnapshot = z.infer<typeof insightSnapshotSchema>;

// --- What the page reads ---------------------------------------------------------------------

/** A tag entry with its picture, as the page draws it. */
export const insightTagRowSchema = insightTagEntrySchema.extend({
    pictureUrl: z.string().nullable(),
});
export type InsightTagRow = z.infer<typeof insightTagRowSchema>;

const tagRowListsShape = Object.fromEntries(
    insightListKinds.map((list) => [list, z.array(insightTagRowSchema)])
) as Record<InsightListKind, z.ZodArray<typeof insightTagRowSchema>>;

export const insightTagRowListsSchema = z.object(tagRowListsShape);
export type InsightTagRowLists = z.infer<typeof insightTagRowListsSchema>;

/** Each half with its picture, and whether the person favourites them, as read now. */
const pairHalfRowSchema = insightPairSchema.shape.a.extend({
    pictureUrl: z.string().nullable(),
    favorite: z.boolean(),
});

export const insightPairRowSchema = insightPairSchema.extend({
    a: pairHalfRowSchema,
    b: pairHalfRowSchema,
});
export type InsightPairRow = z.infer<typeof insightPairRowSchema>;

/** An item list with its first few as tiles, in order; gone or hidden items left out. */
export const insightItemStripSchema = z.object({
    count: z.number(),
    bytes: z.number(),
    items: z.array(mediaListItemSchema),
});
export type InsightItemStrip = z.infer<typeof insightItemStripSchema>;

const itemStripsShape = Object.fromEntries(
    insightItemListKinds.map((list) => [list, insightItemStripSchema])
) as Record<InsightItemListKind, typeof insightItemStripSchema>;

/** An entry the person put away, as the page lists it for bringing back. */
export const insightDismissedRowSchema = z.object({
    list: insightListKindSchema,
    tagId: z.string(),
    name: z.string(),
    pictureUrl: z.string().nullable(),
    favorite: z.boolean(),
});
export type InsightDismissedRow = z.infer<typeof insightDismissedRowSchema>;

export const insightsViewSchema = z.object({
    inventory: insightInventorySchema,
    tags: z.object({
        performer: insightTagRowListsSchema,
    }),
    keywords: insightKeywordListsSchema,
    pairs: z.array(insightPairRowSchema),
    frequentPairs: z.array(insightPairRowSchema),
    items: z.object(itemStripsShape),
    backlog: insightBacklogSchema.extend({ cull: insightBacklogSchema.shape.cull.nullable() }),
    review: insightReviewSchema.nullable(),
    /** Everything put away on a list, newest first, whether or not it would be on it now. */
    dismissed: z.array(insightDismissedRowSchema),
});
export type InsightsView = z.infer<typeof insightsViewSchema>;

/** What the page reads: the snapshot as this person may see it, and how old it is. */
export const insightsResponseSchema = z.object({
    computedAt: z.string().nullable(),
    /** A pass is queued or running, so a newer snapshot is coming. */
    refreshing: z.boolean(),
    insights: insightsViewSchema.nullable(),
});
export type InsightsResponse = z.infer<typeof insightsResponseSchema>;

/** Putting an entry away, so it stops coming back on that list. */
export const insightDismissalSchema = z.object({
    list: insightListKindSchema,
    tagId: z.string().min(1).max(64),
});
export type InsightDismissal = z.infer<typeof insightDismissalSchema>;
