import { z } from "zod";

import { mediaListItemSchema } from "./media.js";

/**
 * The daily pour (§14j): an evening's worth of videos dealt once a day for each person in each
 * room, in sections -- each a different way into the library, a lens.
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

/** A calendar day in the household's zone, `YYYY-MM-DD`. */
export const pourDaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "A day is YYYY-MM-DD");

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
/** Days of pours kept, today included, and offered on the room's day switcher. */
export const POUR_KEEP_DAYS = 30;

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

export const pourResponseSchema = z.object({
    /** The pour's day: the one its library address names (`pour=`). */
    day: pourDaySchema,
    /** Today, in the household's zone, so a past pour can be told from tonight's. */
    today: pourDaySchema,
    items: z.array(pourItemSchema),
    /** Every day with a pour still kept, newest first: the day switcher's stops. */
    days: z.array(pourDaySchema),
});
export type PourResponse = z.infer<typeof pourResponseSchema>;
