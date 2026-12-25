import { z } from "zod";

import { samePersonKinds } from "../samePerson.js";
import { tagSchema } from "./tags.js";

/**
 * One person, two tags (§5f "One person, two tags"): the pairs Review asks about, and what an
 * administrator says of them.
 */

/** Waiting is having no decision. */
export const samePersonLists = ["waiting", "later", "different"] as const;
export const samePersonListSchema = z.enum(samePersonLists);
export type SamePersonList = z.infer<typeof samePersonListSchema>;

const samePersonSideSchema = z.object({
    /** The tag as the merge dialogue takes it, aliases and item count included. */
    tag: tagSchema,
    pictureUrl: z.string().nullable(),
});
export type SamePersonSide = z.infer<typeof samePersonSideSchema>;

export const samePersonPairSchema = z.object({
    /** The one the evidence is about: without a face of their own, or the smaller. */
    performer: samePersonSideSchema,
    /** Who they may be. */
    other: samePersonSideSchema,
    kind: z.enum(samePersonKinds),
    /** How alike their references are, where both have one. */
    similarity: z.number().nullable(),
    /** The evidence in items: `items` of `outOf`. */
    items: z.number().int().nullable(),
    outOf: z.number().int().nullable(),
    /** The two names of theirs most alike, whichever detector found the pair (§5f "Names alike"). */
    names: z.object({ performer: z.string(), other: z.string() }).nullable(),
    list: samePersonListSchema,
    /** Put off: how many more items say so since. */
    since: z.number().int().nullable(),
});
export type SamePersonPair = z.infer<typeof samePersonPairSchema>;

export const samePersonQuerySchema = z.object({
    list: samePersonListSchema.default("waiting"),
    /** Only the pairs this performer is in: their page's line, and where it leads. */
    tagId: z.string().min(1).max(64).optional(),
});
export type SamePersonQuery = z.infer<typeof samePersonQuerySchema>;

export const samePersonPageSchema = z.object({
    pairs: z.array(samePersonPairSchema),
    counts: z.object({
        waiting: z.number().int(),
        later: z.number().int(),
        different: z.number().int(),
    }),
});
export type SamePersonPage = z.infer<typeof samePersonPageSchema>;

const pairInput = {
    tagId: z.string().min(1).max(64),
    otherTagId: z.string().min(1).max(64),
};

export const samePersonDecideSchema = z.object({
    ...pairInput,
    state: z.enum(["later", "different"]),
});
export type SamePersonDecideInput = z.infer<typeof samePersonDecideSchema>;

export const samePersonBringBackSchema = z.object(pairInput);
export type SamePersonBringBackInput = z.infer<typeof samePersonBringBackSchema>;
