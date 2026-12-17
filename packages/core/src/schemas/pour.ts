import { z } from "zod";

import { mediaListItemSchema } from "./media.js";

/**
 * The pour (§14j): an evening's worth of videos, dealt when somebody asks for one, in sections --
 * each a different way into the library, a lens.
 *
 * Every lens is an explicit rule, never a guess at taste (§5e "Ruled out"). A pour draws five
 * from the pool (`POUR_POOL`), so two pours in a row are not one recipe reshuffled. `started` is
 * no longer dealt (2026-12-10) and stays readable for the pours stored before.
 */
export const pourReasonSchema = z.enum([
    "look",
    "performer",
    "neverOpened",
    "lovedNotLately",
    "chance",
    "started",
    /** Three hops of look, each from the last: starts at a loved video, ends somewhere else. */
    "drift",
    /** A loved performer with somebody they share videos with, whom you have barely opened. */
    "pairing",
    /** More from a performer loved in the last fortnight. */
    "latelyLoved",
    /** Rated two or three stars, and not seen for a year. */
    "secondChance",
    /** Tagged in the last fortnight by a face or a name read on screen or in the filename. */
    "newlyNamed",
    /** One person nobody has named yet, seen in several videos (§5f "New people"). */
    "stranger",
    /** A loved source not visited in two months. */
    "source",
    /** A loved tag not visited in two months. */
    "tag",
]);
export type PourReason = z.infer<typeof pourReasonSchema>;

/**
 * One poured item as stored: what it was, why, and -- so its note holds still while it is watched
 * -- when it had last been seen at the moment it was poured.
 */
export const pourEntrySchema = z.object({
    mediaId: z.string().min(1).max(64),
    reason: pourReasonSchema,
    /** The tag the entry was poured for: a performer, source or tag, or a pairing's loved one. */
    tagId: z.string().min(1).max(64).optional(),
    /** A pairing's other performer. */
    pairTagId: z.string().min(1).max(64).optional(),
    /** The loved video a `look` entry looks like, or a `drift` set out from. */
    likeId: z.string().min(1).max(64).optional(),
    /** The gathering a `stranger` entry is one of (`FaceAppearance.newPersonId`). */
    newPersonId: z.string().min(1).max(64).optional(),
    /** `lastViewedAt` when poured, or null for never; read for the note, never for the rule. */
    seenAt: z.string().nullable(),
});
export type PourEntry = z.infer<typeof pourEntrySchema>;

export const pourEntriesSchema = z.array(pourEntrySchema).max(60);

/** How many items a pour holds, and how many each lens pours before the shortfall is made up. */
export const POUR_SIZE = 30;
/** How many lenses a mixed pour draws from the pool, and how many each pours. */
export const POUR_LENSES = 5;
export const POUR_SHARE = 6;
/** The lenses a mixed pour draws from, five at a time, in an order of the pour's own. */
export const POUR_POOL = [
    "look",
    "drift",
    "performer",
    "pairing",
    "latelyLoved",
    "neverOpened",
    "lovedNotLately",
    "secondChance",
    "newlyNamed",
    "stranger",
    "source",
    "tag",
    "chance",
] as const satisfies readonly PourReason[];

/**
 * A pour on one idea (§14j "A theme"): the whole evening is one performer from first to last, one
 * long drift, a pairing, or one stranger. About one pour in five, by the pour's own draw.
 */
export const pourThemeSchema = z.enum(["vertical", "drift", "pairing", "stranger"]);
export type PourTheme = z.infer<typeof pourThemeSchema>;
export const POUR_THEMED_CHANCE = 0.2;
/** Fewer than this and the idea is not an evening: the pour is mixed instead. */
export const POUR_THEME_MIN = 12;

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
    /** The name of the tag it was poured for. */
    tagName: z.string().nullable(),
    /** A pairing's other performer, by name. */
    pairTagName: z.string().nullable(),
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

export const pourSchema = pourStopSchema.extend({
    /** The one idea the pour is on, or null for the mix. */
    theme: pourThemeSchema.nullable(),
    items: z.array(pourItemSchema),
});
export type Pour = z.infer<typeof pourSchema>;

export const pourResponseSchema = z.object({
    /** The pour asked for -- unnamed, this evening's latest -- or null with none this evening. */
    pour: pourSchema.nullable(),
    /** Every pour still kept, newest first. */
    pours: z.array(pourStopSchema),
    /** One is being dealt for this viewer here now: it lands in a while, and asking again waits for it. */
    pouring: z.boolean(),
});
export type PourResponse = z.infer<typeof pourResponseSchema>;
