import { z } from "zod";

import { REEL_ITEM_LIMIT } from "../clips.js";
import { collectionVisibilitySchema, sortDirectionSchema, type SortDirection } from "../domain.js";
import { frameRateSchema, parseFrameRateKey, rateShareSchema } from "../timeline.js";
import { clipSchema } from "./clips.js";
import { collectionCoverSchema } from "./media.js";

/**
 * Reel contracts (§14d).
 *
 * A reel is an ordered arrangement of spans, shared by the same gesture as a playlist or a saved
 * view and holding **nothing but its owner's clips**. That invariant is what answers most of
 * what would otherwise be hard here: a retime can name every reel it will reach, a discard
 * cannot shorten a stranger's work, and an entry needs no author because they all belong to the
 * person already named on the reel.
 */

export const createReelSchema = z.object({
    name: z.string().trim().min(1).max(200),
    description: z.string().trim().max(1000).nullish(),
    visibility: collectionVisibilitySchema.default("private"),
    /** Spans to start it with, so "make a reel out of what I have selected" is one request. */
    clipIds: z.array(z.string()).max(REEL_ITEM_LIMIT).optional(),
});
export type CreateReelInput = z.infer<typeof createReelSchema>;

export const updateReelSchema = z
    .object({
        name: z.string().trim().min(1).max(200).optional(),
        description: z.string().trim().max(1000).nullable().optional(),
        visibility: collectionVisibilitySchema.optional(),
    })
    .refine((value) => Object.keys(value).length > 0, { message: "Nothing to change" });
export type UpdateReelInput = z.infer<typeof updateReelSchema>;

export const reelSchema = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    visibility: collectionVisibilitySchema,
    /** Spans in it, including any whose item this viewer cannot currently reach. */
    itemCount: z.number(),
    /**
     * How long the reel takes to watch: the sum of its spans' **run** times, not their lengths.
     *
     * A twenty-second span at half speed is forty seconds of somebody's evening, so the two
     * differ on exactly the reels somebody took trouble over.
     */
    runningMs: z.number(),
    ownerName: z.string(),
    /** A few covers from across it, for the card. Same reasoning as a playlist's. */
    covers: z.array(collectionCoverSchema),
    /** Whether this viewer may change it. False for a reel shared by someone else. */
    editable: z.boolean(),
    createdAt: z.string(),
    updatedAt: z.string(),
});
export type Reel = z.infer<typeof reelSchema>;

export const reelSorts = ["updated", "created", "name", "duration", "clipCount"] as const;
export const reelSortSchema = z.enum(reelSorts);
export type ReelSort = z.infer<typeof reelSortSchema>;

const REEL_NATURAL_DIRECTION: Record<ReelSort, SortDirection> = {
    updated: "desc",
    created: "desc",
    name: "asc",
    duration: "desc",
    clipCount: "desc",
};
export const reelNaturalDirection = (sort: ReelSort): SortDirection => REEL_NATURAL_DIRECTION[sort];

/** Whose reels to list. Not two stacked walls: at a few hundred, that stops being readable. */
export const reelOwnerships = ["mine", "shared", "all"] as const;
export const reelOwnershipSchema = z.enum(reelOwnerships);
export type ReelOwnership = z.infer<typeof reelOwnershipSchema>;

export const reelQuerySchema = z.object({
    /**
     * Free text over name and description, matched with `LIKE` and not FTS5.
     *
     * §5c's own argument against a trigram index — it doubles the index for a case prefix search
     * handles — applies with far more force to a few hundred short names than it does to the
     * library, so nothing here earns a second search table.
     */
    search: z.string().trim().max(200).optional(),
    ownership: reelOwnershipSchema.default("all"),
    sort: reelSortSchema.default("updated"),
    direction: sortDirectionSchema.optional(),
    limit: z.coerce.number().int().min(1).max(200).default(48),
    page: z.coerce.number().int().min(0).default(0),
});
export type ReelQuery = z.infer<typeof reelQuerySchema>;

export const reelListResponseSchema = z.object({
    items: z.array(reelSchema),
    page: z.number(),
    pageSize: z.number(),
    hasMore: z.boolean(),
    total: z.number(),
});
export type ReelListResponse = z.infer<typeof reelListResponseSchema>;

/**
 * One span at one position, with everything the player needs to open it.
 *
 * No author: by the owner invariant every span in a reel belongs to the person already named on
 * the reel, so saying it per row would be repeating the header once per entry.
 */
export const reelEntrySchema = z.object({
    /** `ReelItem.id`. What `remove` and `move` name, because a clip id may appear twice. */
    id: z.string(),
    position: z.number(),
    clip: clipSchema,
    media: z.object({
        id: z.string(),
        title: z.string(),
        coverUrl: z.string().nullable(),
        durationMs: z.number().nullable(),
        /**
         * Whether the browser can play this file as it stands (§8).
         *
         * Computed server-side, and the reason this endpoint returns entries rather than clip
         * ids. §8b notes `directPlay` lives on the item's detail and not on a list row, which is
         * why stepping through the library fetches the next item's details before warming
         * anything. A reel cannot pay a round trip per span, and without this the player has no
         * way to know which span it may warm and which it must skip.
         */
        directPlay: z.boolean(),
    }),
});
export type ReelEntry = z.infer<typeof reelEntrySchema>;

export const reelItemsResponseSchema = z.object({
    /**
     * The whole reel, in order, never a page.
     *
     * A reel is played in one pass, and paging it would make the player ask a second question
     * part way through — the one moment it must not. That promise is only honest because
     * `REEL_ITEM_LIMIT` bounds the answer.
     */
    items: z.array(reelEntrySchema),
    /** Spans in the reel, including any dropped from `items` for being unreachable. */
    total: z.number(),
    runningMs: z.number(),
});
export type ReelItemsResponse = z.infer<typeof reelItemsResponseSchema>;

export const addReelItemsSchema = z.object({
    clipIds: z.array(z.string()).min(1).max(REEL_ITEM_LIMIT),
});
export type AddReelItemsInput = z.infer<typeof addReelItemsSchema>;

export const moveReelItemSchema = z.object({
    /** A `ReelItem.id`: the same clip may sit at two positions, so a clip id names no row. */
    itemId: z.string(),
    /** Zero-based destination, clamped to the ends rather than rejected. */
    toIndex: z.number().int().min(0),
});
export type MoveReelItemInput = z.infer<typeof moveReelItemSchema>;

/**
 * What the export dialog shows before anything is downloaded (§14d "Editor export").
 *
 * The rates are there so the choice of timeline rate is made knowing what it will conform;
 * the libraries so a missing network path is named rather than discovered as "media offline"
 * in Resolve; the warnings for files an editor will struggle with, counted and named.
 */
export const reelExportWarningSchema = z.object({
    /**
     * `mpegts`: a transport stream, which Resolve may not open.
     * `vfr`: frames at a varying rate, which Resolve conforms, so cuts can land a frame off.
     * `inferredRate`: probed before exact rates were recorded; the rate is read from a rounding.
     */
    kind: z.enum(["mpegts", "vfr", "inferredRate"]),
    clipCount: z.number().int(),
    /** A few of the file names, enough to find them. */
    files: z.array(z.string()),
    /** The reels those clips are in, so an export of several says which to look at. */
    reels: z.array(z.string()),
});
export type ReelExportWarning = z.infer<typeof reelExportWarningSchema>;

export const reelExportPreviewSchema = z.object({
    /**
     * One row per reel, in the order asked for: each becomes a timeline. A reel with no clips
     * this viewer can reach is listed at zero and left out of the file.
     */
    reels: z.array(
        z.object({
            id: z.string(),
            name: z.string(),
            clipCount: z.number().int(),
            /** Whether a label, tag or rating gives it a markers EDL to download. */
            hasMarkers: z.boolean(),
        })
    ),
    clipCount: z.number().int(),
    /** Spans in the reels this viewer cannot reach, which the timelines leave out. */
    unreachableCount: z.number().int(),
    /** Across every reel: one rate is chosen for all the timelines. */
    rates: z.array(rateShareSchema),
    recommended: frameRateSchema,
    /** The rates a timeline may be cut at. */
    options: z.array(frameRateSchema),
    libraries: z.array(
        z.object({
            id: z.string(),
            label: z.string(),
            networkPath: z.string().nullable(),
            clipCount: z.number().int(),
        })
    ),
    warnings: z.array(reelExportWarningSchema),
    /** One file as Resolve will look for it, so a wrong share is visible before importing. */
    samplePath: z.string().nullable(),
});
export type ReelExportPreview = z.infer<typeof reelExportPreviewSchema>;

/**
 * Most reels one export takes. Each is a timeline an editor scrolls through in a bin, and the
 * ids ride the query string; fifty is past what anyone imports at once and well inside a URL.
 */
export const MAX_EXPORT_REELS = 50;

const frameRateParam = z.string().transform((value, ctx) => {
    const rate = parseFrameRateKey(value);

    if (!rate) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Not a frame rate" });

        return z.NEVER;
    }

    return rate;
});

/** `?rate=30000/1001` on one reel's markers download. */
export const reelExportQuerySchema = z.object({ rate: frameRateParam });

/** `?ids=a,b,c`: several reels into one file, in that order, each once. */
export const reelsExportPreviewQuerySchema = z.object({
    ids: z
        .string()
        .transform((value) => [...new Set(value.split(",").map((id) => id.trim()))].filter(Boolean))
        .pipe(z.array(z.string().max(64)).min(1).max(MAX_EXPORT_REELS)),
});

export const reelsExportQuerySchema = reelsExportPreviewQuerySchema.extend({
    rate: frameRateParam,
    /** `names=1`: tags and rating written into each clip's name as well as the markers. */
    names: z
        .enum(["0", "1"])
        .optional()
        .transform((value) => value === "1"),
});
