import { z } from "zod";

import type { MediaQuery } from "./schemas/media.js";
import { FILTER_RULE_LIMIT } from "./schemas/filterLogic.js";

/**
 * Find and Leap (§5e "Find and leap"): what in other items matches a moment of this one.
 *
 * One question asked two ways. The Find tray asks for a grid of them, measured from a pinned
 * frame; Leap asks for the single best, measured from the frame on screen.
 */

/**
 * Whose items may be offered: anybody's, those sharing a performer with the item asked from, or
 * those with somebody else. A condition on the matches, never a part of their score.
 */
export const findPersonSchema = z.enum(["any", "same", "other"]);
export type FindPerson = z.infer<typeof findPersonSchema>;

/**
 * One person in a frame, by where the middle of them is: "x,y", as fractions of it. A place and
 * not a number, so that it still means them a moment later in the same shot.
 */
const whoSchema = z.string().regex(/^[01](\.\d{1,3})?,[01](\.\d{1,3})?$/);

const checkSchema = z
    .enum(["0", "1"])
    .default("0")
    .transform((value) => value === "1");

/** The most matches one question answers: what the tray shows. */
export const FIND_LIMIT = 60;

export const findQuerySchema = z.object({
    at: z.coerce.number().int().min(0).optional(),
    /** What a match has to be like. Neither leaves who may be offered, ordered by look. */
    look: checkSchema,
    pose: checkSchema,
    /** With `pose`: whose, of several people. The nearest to here, or the most prominent. */
    who: whoSchema.optional(),
    person: findPersonSchema.default("any"),
    /** With `same`: which of the item's performers. Ignored when the item does not carry them. */
    performer: z
        .string()
        .regex(/^[\w-]{1,64}$/)
        .optional(),
    /** Items not to offer, nor any copy of one: everywhere a run of leaps has been. */
    skip: z
        .string()
        .optional()
        .transform((raw) => (raw ? raw.split(",").filter(Boolean) : []))
        .pipe(z.array(z.string().regex(/^[\w-]{1,64}$/)).max(200)),
    limit: z.coerce.number().int().min(1).max(FIND_LIMIT).default(FIND_LIMIT),
});
export type FindQuery = z.infer<typeof findQuerySchema>;

const pictured = z.object({
    id: z.string(),
    title: z.string(),
    /** The moment, for a video; null for a photograph. */
    atMs: z.number().int().nullable(),
    /** The sprite tile at `atMs`, or the cover without one. */
    pictureUrl: z.string().nullable(),
});

export const findMatchSchema = pictured.extend({
    /** Whose pose matched, where a pose was asked about: what the next leap follows. */
    who: whoSchema.nullable(),
});
export type FindMatch = z.infer<typeof findMatchSchema>;

const posePersonSchema = z.object({
    who: whoSchema,
    /** Around them, as fractions of the picture. */
    box: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }),
    /** Whether theirs is the pose asked about. */
    asked: z.boolean(),
});
export type PosePerson = z.infer<typeof posePersonSchema>;

export const findMatchesSchema = z.object({
    /** The frame asked about. */
    asked: pictured,
    /** Who the item asked from is tagged with; empty leaves nothing for `person` to go by. */
    performers: z.array(z.object({ tagId: z.string(), name: z.string() })),
    /** What was applied: `any` when `person` was asked for and nobody is tagged. */
    person: findPersonSchema,
    /** What the order went by; neither when it was only `person`. */
    used: z.object({ look: z.boolean(), pose: z.boolean() }),
    /**
     * Why a pose asked for was not used: too little of the library read yet, this item not read
     * yet, or nobody showing clearly in the frame. Null when it was used, or not asked for.
     */
    poseLeftOut: z.enum(["early", "unread", "none"]).nullable(),
    /** Whose pose there is to ask about in the frame, the most prominent first. */
    people: z.array(posePersonSchema),
    /** Best first. */
    matches: z.array(findMatchSchema),
});
export type FindMatches = z.infer<typeof findMatchesSchema>;

/**
 * `person` as the library's own filter, so that the tray, a leap and "Open all in the Library"
 * cannot disagree about who is let in.
 *
 * Somebody else means tagged with somebody and with none of these: an item with nobody tagged
 * might well be the same person, so it is left out.
 */
export const personFilter = (
    person: FindPerson,
    performerIds: readonly string[]
): Pick<MediaQuery, "tags" | "notTags" | "groups"> => {
    const ids = performerIds.slice(0, FILTER_RULE_LIMIT);

    if (person === "any" || ids.length === 0) return {};
    if (person === "same") {
        return ids.length === 1
            ? { tags: ids }
            : { groups: [{ match: "any", rules: ids.map((id) => ({ t: "tag", id })) }] };
    }

    return {
        notTags: ids,
        groups: [{ match: "none", rules: [{ t: "untagged", kind: "performer" }] }],
    };
};
