import { z } from "zod";

import { mediaListItemSchema } from "./media.js";

/**
 * The daily pour (§14j): an evening's worth of videos dealt once a day for each person in each
 * room, each with the reason it was poured.
 *
 * Every reason is an explicit rule about the viewer's own history -- never a guess at taste
 * (§5e "Ruled out"): never opened, loved and not seen for two months, a loved performer not
 * visited for two months, started and not finished, or chance.
 */
export const pourReasonSchema = z.enum([
    "neverOpened",
    "lovedNotLately",
    "performer",
    "started",
    "chance",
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
    /** `lastViewedAt` when poured, or null for never; read for the note, never for the rule. */
    seenAt: z.string().nullable(),
});
export type PourEntry = z.infer<typeof pourEntrySchema>;

export const pourEntriesSchema = z.array(pourEntrySchema).max(60);

/** How many items a pour holds, and how many come from each reason before topping up. */
export const POUR_SIZE = 30;
export const POUR_MIX: Record<PourReason, number> = {
    neverOpened: 12,
    lovedNotLately: 8,
    performer: 5,
    started: 3,
    chance: 2,
};
/** Days of pours kept, today included: a link to an earlier one still opens for a while. */
export const POUR_KEEP_DAYS = 14;

export const pourItemSchema = z.object({
    /** The item as a tile; null once it has gone -- trashed, hidden, or out of reach. */
    item: mediaListItemSchema.nullable(),
    mediaId: z.string(),
    reason: pourReasonSchema,
    tagId: z.string().nullable(),
    /** The performer's name for a `performer` entry. */
    tagName: z.string().nullable(),
    seenAt: z.string().nullable(),
    /** Viewed, tasted or rated since it was poured: the evening has reached it. */
    touched: z.boolean(),
});
export type PourItem = z.infer<typeof pourItemSchema>;

export const pourResponseSchema = z.object({
    /** Today, in the household's zone: the day the pour's library address names (`pour=`). */
    day: pourDaySchema,
    items: z.array(pourItemSchema),
});
export type PourResponse = z.infer<typeof pourResponseSchema>;
