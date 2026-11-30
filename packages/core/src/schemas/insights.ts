import { z } from "zod";

/**
 * Insights (§14i): one person's look at one room, worked out while nobody is using the site and
 * read back as a single row.
 *
 * Descriptive only. Every figure here is a count or an average of what the person has already
 * said -- their ratings, hearts and views -- and nothing predicts what they would like (§5e).
 * Every list names tags, so each entry opens that tag's page or a Library set of its items.
 */

/** The tag facets that get taste lists: performers and sources, in each room's own words. */
export const insightTagKinds = ["performer", "source"] as const;
export const insightTagKindSchema = z.enum(insightTagKinds);
export type InsightTagKind = z.infer<typeof insightTagKindSchema>;

/**
 * The taste lists, each a question about one facet's tags.
 *
 * - `ratedNotFavorite`: rated highly by you, and not one of your favourites.
 * - `favoritesFew`: a favourite with very few items.
 * - `favoritesCold`: a favourite you have not watched in a long time.
 * - `favoritesUnwatched`: a favourite with items you have never watched.
 * - `lowRated`: rated low by you, consistently.
 */
export const insightListKinds = [
    "ratedNotFavorite",
    "favoritesFew",
    "favoritesCold",
    "favoritesUnwatched",
    "lowRated",
] as const;
export const insightListKindSchema = z.enum(insightListKinds);
export type InsightListKind = z.infer<typeof insightListKindSchema>;

/** One tag's figures for one person, as the worker counts them before ranking. */
export const insightTagStatSchema = z.object({
    tagId: z.string(),
    name: z.string(),
    favorite: z.boolean(),
    items: z.number(),
    rated: z.number(),
    ratingSum: z.number(),
    unwatched: z.number(),
    lastViewedAt: z.string().nullable(),
});
export type InsightTagStat = z.infer<typeof insightTagStatSchema>;

/** One tag on one list. */
export const insightTagEntrySchema = z.object({
    tagId: z.string(),
    name: z.string(),
    favorite: z.boolean(),
    /** Items (videos and photos) the person can see. */
    items: z.number(),
    /** Of those, how many they rated, and the plain average of those ratings. */
    rated: z.number(),
    average: z.number().nullable(),
    /** Items never counted as watched. */
    unwatched: z.number(),
    /** The latest view of any of its items, or null for never. */
    lastViewedAt: z.string().nullable(),
    /**
     * Items whose own text names the tag and do not carry it (§5b), so a favourite with few
     * items can say how many more are probably there. Only on `favoritesFew`.
     */
    mentions: z.number().optional(),
});
export type InsightTagEntry = z.infer<typeof insightTagEntrySchema>;

export const insightTagListsSchema = z.object({
    ratedNotFavorite: z.array(insightTagEntrySchema),
    favoritesFew: z.array(insightTagEntrySchema),
    favoritesCold: z.array(insightTagEntrySchema),
    favoritesUnwatched: z.array(insightTagEntrySchema),
    lowRated: z.array(insightTagEntrySchema),
});
export type InsightTagLists = z.infer<typeof insightTagListsSchema>;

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
    /** Items rated 1 to 5, in that order. */
    ratings: z.array(z.number()).length(5),
    coverage: z.object({
        rated: z.number(),
        watched: z.number(),
        withPerformer: z.number(),
    }),
    /** Items added per calendar month (`YYYY-MM`), oldest first, months with none left out. */
    addedByMonth: z.array(labelledCountSchema),
});
export type InsightInventory = z.infer<typeof insightInventorySchema>;

export const insightBacklogSchema = z.object({
    /** Watched at least `INSIGHT_WATCHED_OFTEN` times and never rated. */
    watchedOftenUnrated: z.number(),
    /** Added more than `INSIGHT_NEVER_OPENED_DAYS` ago and never watched. */
    neverOpened: z.number(),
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
export const INSIGHT_SNAPSHOT_VERSION = 1;

export const insightSnapshotSchema = z.object({
    version: z.literal(INSIGHT_SNAPSHOT_VERSION),
    inventory: insightInventorySchema,
    tags: z.object({
        performer: insightTagListsSchema,
        source: insightTagListsSchema,
    }),
    backlog: insightBacklogSchema,
    review: insightReviewSchema.nullable(),
});
export type InsightSnapshot = z.infer<typeof insightSnapshotSchema>;

/** What the page reads: the snapshot as this person may see it, and how old it is. */
export const insightsResponseSchema = z.object({
    computedAt: z.string().nullable(),
    /** A pass is queued or running, so a newer snapshot is coming. */
    refreshing: z.boolean(),
    snapshot: insightSnapshotSchema
        .extend({
            backlog: insightBacklogSchema.extend({
                cull: insightBacklogSchema.shape.cull.nullable(),
            }),
        })
        .nullable(),
});
export type InsightsResponse = z.infer<typeof insightsResponseSchema>;

/** Putting an entry away, so it stops coming back on that list. */
export const insightDismissalSchema = z.object({
    list: insightListKindSchema,
    tagId: z.string().min(1).max(64),
});
export type InsightDismissal = z.infer<typeof insightDismissalSchema>;
