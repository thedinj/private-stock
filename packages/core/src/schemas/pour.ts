import { z } from "zod";

import { mediaListItemSchema } from "./media.js";

/**
 * The pour (§14j): an evening's worth of videos, dealt when somebody asks for one, in sections --
 * each a different way into the library, a lens.
 *
 * Every lens is an explicit rule, never a guess at taste (§5e "Ruled out"): what looks like a
 * video you loved, one loved performer not visited for two months, never opened, loved and not
 * seen for two months, and chance. `started` is no longer dealt (2026-12-10) and stays readable
 * for the pours stored before.
 */
export const pourReasonSchema = z.enum([
    "look",
    "performer",
    "neverOpened",
    "lovedNotLately",
    "chance",
    "started",
]);
export type PourReason = z.infer<typeof pourReasonSchema>;

/**
 * One poured item as stored: what it was, why, and -- so its note holds still while it is watched
 * -- when it had last been seen at the moment it was poured.
 */
export const pourEntrySchema = z.object({
    mediaId: z.string().min(1).max(64),
    reason: pourReasonSchema,
    /** The performer a `performer` entry was poured for. */
    tagId: z.string().min(1).max(64).optional(),
    /** The loved video a `look` entry looks like. */
    likeId: z.string().min(1).max(64).optional(),
    /** `lastViewedAt` when poured, or null for never; read for the note, never for the rule. */
    seenAt: z.string().nullable(),
});
export type PourEntry = z.infer<typeof pourEntrySchema>;

export const pourEntriesSchema = z.array(pourEntrySchema).max(60);

/** How many items a pour holds, and how many each lens pours before the shortfall is made up. */
export const POUR_SIZE = 30;
export const POUR_MIX: Record<PourReason, number> = {
    look: 6,
    performer: 6,
    neverOpened: 6,
    lovedNotLately: 6,
    chance: 6,
    started: 0,
};
/** How many pours are kept for each person and room, and offered on the card's arrows. */
export const POUR_KEEP = 30;
/** The hour, in the household's zone, at which an evening is over and its pours put away. */
export const POUR_MORNING_HOUR = 5;

export const pourItemSchema = z.object({
    /** The item as a tile; null once it has gone -- trashed, hidden, or out of reach. */
    item: mediaListItemSchema.nullable(),
    mediaId: z.string(),
    reason: pourReasonSchema,
    tagId: z.string().nullable(),
    /** The performer's name for a `performer` entry. */
    tagName: z.string().nullable(),
    /** The title of the video a `look` entry looks like, while it is still there. */
    likeTitle: z.string().nullable(),
    seenAt: z.string().nullable(),
    /** Viewed, tasted or rated since it was poured: the evening has reached it. */
    touched: z.boolean(),
});
export type PourItem = z.infer<typeof pourItemSchema>;

/** A pour as the card's arrows name it. */
export const pourStopSchema = z.object({
    /** What its library address names (`pour=`). */
    id: z.string(),
    pouredAt: z.string(),
    /** Poured this evening, rather than an earlier one. */
    tonight: z.boolean(),
});
export type PourStop = z.infer<typeof pourStopSchema>;

export const pourSchema = pourStopSchema.extend({ items: z.array(pourItemSchema) });
export type Pour = z.infer<typeof pourSchema>;

export const pourResponseSchema = z.object({
    /** The pour asked for -- unnamed, this evening's latest -- or null with none this evening. */
    pour: pourSchema.nullable(),
    /** Every pour still kept, newest first. */
    pours: z.array(pourStopSchema),
});
export type PourResponse = z.infer<typeof pourResponseSchema>;
