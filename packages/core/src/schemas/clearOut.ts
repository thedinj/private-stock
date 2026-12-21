import { z } from "zod";

import { bulkActionFailureSchema } from "./bulkActions.js";

/**
 * Clearing out (§10j): the piles your verdicts make, and a performer's nuke.
 *
 * Two use cases with two rules. The pile deletes only what you rated 2★ or lower, never anything
 * unseen or unrated. The nuke is the deliberate exception, a one-time verdict on one performer
 * that reaches what you have not seen.
 */

/**
 * The pile's switches: what keeps an item back even though your rating says it goes. Both on by
 * default. "Someone else rated it 3★ or more, or favourited it" is not a switch: nobody can
 * turn it off.
 */
export const clearOutSwitchesSchema = z.object({
    /** A performer you favourited is in it. */
    favPerformer: z.boolean(),
    /** It has clips, which reels are cut from (§14d). */
    clips: z.boolean(),
});
export type ClearOutSwitches = z.infer<typeof clearOutSwitchesSchema>;

export const DEFAULT_CLEAR_OUT_SWITCHES: ClearOutSwitches = { favPerformer: true, clips: true };

/**
 * The Library's "Clearing out" filter (§10j): what a send of Thin or worse would take now, so
 * the pile can be looked over in the grid and the viewer first. One value per setting of the
 * switches; `thin` is both keeps on, and each "With" names the items a keep switched off lets
 * back in. Words rather than flags so a hand-edited address cannot half-set it.
 */
export const clearOutFilters = [
    "thin",
    "thinWithFavPerformers",
    "thinWithClips",
    "thinWithBoth",
] as const;
export const clearOutFilterSchema = z.enum(clearOutFilters);
export type ClearOutFilter = z.infer<typeof clearOutFilterSchema>;

export const clearOutFilterOf = (switches: ClearOutSwitches): ClearOutFilter =>
    switches.favPerformer
        ? switches.clips
            ? "thin"
            : "thinWithClips"
        : switches.clips
          ? "thinWithFavPerformers"
          : "thinWithBoth";

export const clearOutSwitchesOf = (filter: ClearOutFilter): ClearOutSwitches => ({
    favPerformer: filter === "thin" || filter === "thinWithClips",
    clips: filter === "thin" || filter === "thinWithFavPerformers",
});

export const clearOutPileSorts = ["size", "performer", "resolution"] as const;
export type ClearOutPileSort = (typeof clearOutPileSorts)[number];

/** "1" or "0" in an address, a boolean everywhere else. */
const flag = (fallback: boolean) =>
    z
        .enum(["0", "1"])
        .optional()
        .transform((value) => (value === undefined ? fallback : value === "1"));

/** The pile's page, as its address spells it. */
export const clearOutPileQuerySchema = z.object({
    sort: z.enum(clearOutPileSorts).default("size"),
    /** Only what you spared, to look over and take back. */
    spared: flag(false),
    favPerformer: flag(true),
    clips: flag(true),
    offset: z.coerce.number().int().min(0).default(0),
    limit: z.coerce.number().int().min(1).max(120).default(60),
});
export type ClearOutPileQuery = z.infer<typeof clearOutPileQuerySchema>;

export const clearOutPileItemSchema = z.object({
    id: z.string(),
    title: z.string().nullable(),
    relPath: z.string(),
    kind: z.enum(["image", "video"]),
    bytes: z.number(),
    /** Your rating: 1 or 2, which is what put it here. */
    rating: z.number(),
    /** The shorter side, which is what resolution means here (§14e). */
    shortSide: z.number().nullable(),
    durationMs: z.number().nullable(),
    /** The first performer on it, by name, for the caption. */
    performer: z.string().nullable(),
    coverUrl: z.string().nullable(),
    /** You spared it: it stays where it is in the grid, dimmed, and is never sent. */
    spared: z.boolean(),
});
export type ClearOutPileItem = z.infer<typeof clearOutPileItemSchema>;

export const clearOutPileSummarySchema = z.object({
    /** What a send would take now, with these switches. */
    goes: z.number(),
    goesBytes: z.number(),
    /**
     * Photos among what goes. The pass over the pile opens on the Videos tab, which can order
     * it biggest first; a photo moves it to the All tab, which cannot (§10j).
     */
    goesPhotos: z.number(),
    /** Kept back by each switch, whether it is on or not, so turning it off can be weighed. */
    keptFavPerformer: z.number(),
    keptClips: z.number(),
    /** Kept because someone else rated it 3★+ or favourited it. Not a switch. */
    keptOthers: z.number(),
    spared: z.number(),
});
export type ClearOutPileSummary = z.infer<typeof clearOutPileSummarySchema>;

export const clearOutPileResponseSchema = z.object({
    items: z.array(clearOutPileItemSchema),
    hasMore: z.boolean(),
    summary: clearOutPileSummarySchema,
    /** Unrated videos under 480: a pile for the tasting, never for the bin. */
    lowRes: z.object({ count: z.number(), bytes: z.number() }),
    retentionDays: z.number(),
});
export type ClearOutPileResponse = z.infer<typeof clearOutPileResponseSchema>;

export const clearOutSpareInputSchema = z.object({
    mediaId: z.string().min(1),
    spared: z.boolean(),
});
export type ClearOutSpareInput = z.infer<typeof clearOutSpareInputSchema>;

/** What a nuke reaches beyond its default. Both off each time the dialog opens. */
export const nukeReachSchema = z.object({
    /** Their solo items you rated 3★+ go too. */
    everythingSolo: z.boolean(),
    /** And your favourite items. Offered only under `everythingSolo`. */
    favouritesToo: z.boolean(),
});
export type NukeReach = z.infer<typeof nukeReachSchema>;

export const nukeItemSchema = z.object({
    id: z.string(),
    title: z.string().nullable(),
    relPath: z.string(),
    kind: z.enum(["image", "video"]),
    bytes: z.number(),
    coverUrl: z.string().nullable(),
    rating: z.number().nullable(),
    favorite: z.boolean(),
    /** Rated, watched or opened. A nuke reaches what is not, which is the point of it. */
    seen: z.boolean(),
    /** Someone else is in it too. Always stays. */
    shared: z.boolean(),
    /** Someone else rated it 3★+ or favourited it. Always stays. */
    othersKeep: z.boolean(),
    /** You cut clips from it. Stays, as in the pile, unless moved to Goes by hand. */
    hasClip: z.boolean(),
    spared: z.boolean(),
});
export type NukeItem = z.infer<typeof nukeItemSchema>;

export const nukePreviewResponseSchema = z.object({
    tag: z.object({ id: z.string(), name: z.string() }),
    items: z.array(nukeItemSchema),
    retentionDays: z.number(),
});
export type NukePreviewResponse = z.infer<typeof nukePreviewResponseSchema>;

const idList = z.array(z.string().min(1)).max(5_000);

export const clearOutStartInputSchema = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("pile"), switches: clearOutSwitchesSchema }),
    z.object({
        kind: z.literal("performer"),
        tagId: z.string().min(1),
        reach: nukeReachSchema,
        /** Tiles moved by hand in the dialog. For this send only, never a spare. */
        moveToGoes: idList,
        moveToStays: idList,
    }),
]);
export type ClearOutStartInput = z.infer<typeof clearOutStartInputSchema>;

export const clearOutStartResponseSchema = z.object({
    id: z.string(),
    /** What the send expects to take, as it stands now. Each batch plans afresh. */
    planned: z.number(),
    plannedBytes: z.number(),
});
export type ClearOutStartResponse = z.infer<typeof clearOutStartResponseSchema>;

export const clearOutBatchInputSchema = z.object({
    /** The last item id the previous batch reached, or null to begin. */
    cursor: z.string().nullable(),
});
export type ClearOutBatchInput = z.infer<typeof clearOutBatchInputSchema>;

export const clearOutBatchResponseSchema = z.object({
    trashed: z.number(),
    failed: z.array(bulkActionFailureSchema),
    cursor: z.string().nullable(),
    done: z.boolean(),
    /** The whole send so far. */
    totalTrashed: z.number(),
    totalBytes: z.number(),
});
export type ClearOutBatchResponse = z.infer<typeof clearOutBatchResponseSchema>;

/** A clear-out with items still in the bin, as the bin lists it: one line, restorable whole. */
export const clearOutLineSchema = z.object({
    id: z.string(),
    summary: z.string(),
    createdAt: z.string(),
    deletedBy: z.string().nullable(),
    openCount: z.number(),
    openBytes: z.number(),
});
export type ClearOutLine = z.infer<typeof clearOutLineSchema>;

export const clearOutRestoreResponseSchema = z.object({ queued: z.number() });
export type ClearOutRestoreResponse = z.infer<typeof clearOutRestoreResponseSchema>;
