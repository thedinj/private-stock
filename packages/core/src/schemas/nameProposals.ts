import { z } from "zod";

import { ocrMatchRowSchema } from "./ocrMatch.js";
import { tagNameSchema } from "./tags.js";

/**
 * New names (§5d "New names"): the lists, a proposal as the screen shows it, and the decisions.
 *
 * Every decision can be taken back, so there is no list a proposal cannot leave: Later and Skipped
 * are brought back to Waiting, and an Added one is undone from Added. Already tagged is Waiting's
 * other half rather than a decision: nobody decided them, and adding one would tag nothing.
 *
 * Skipped is stored as `notName`, its first name: a handle can be a name and still no use as a
 * tag -- `piper` -- and the list said otherwise.
 */

export const nameProposalLists = ["waiting", "tagged", "later", "notName", "added"] as const;
export const nameProposalListSchema = z.enum(nameProposalLists);
export type NameProposalList = z.infer<typeof nameProposalListSchema>;

/** The decisions a row records. Waiting is having none. */
export const nameProposalStates = ["later", "notName", "added"] as const;

const proposalTagSchema = z.object({
    tagId: z.string(),
    name: z.string(),
    kind: z.string(),
    /** Known only by a label (§6 "Mystery performers"): the handle would name them. */
    unnamed: z.boolean().optional(),
});

export const nameProposalSchema = z.object({
    key: z.string(),
    handle: z.string(),
    /** Items it is read on now. */
    itemCount: z.number().int(),
    domains: z.array(z.string()),
    /** The names offered, primary first: a name split from the handle, then every spelling. */
    names: z.array(z.string()),
    variants: z.array(z.object({ text: z.string(), itemCount: z.number().int() })),
    misreadings: z.array(z.object({ text: z.string(), itemCount: z.number().int() })),
    coTags: z.array(proposalTagSchema.extend({ itemCount: z.number().int() })),
    /** Where it goes unless changed: the performer most of its items already carry. */
    likely: proposalTagSchema.nullable(),
    /**
     * Names it may be a misreading of: a letter away, or one of them cut short. Going to one of
     * them tags its items without making the handle an alias, unless an alias is turned on.
     */
    near: z.array(
        z.object({
            tagId: z.string(),
            name: z.string(),
            kind: z.string(),
            how: z.enum(["letter", "cut"]),
            /** The alias that matched, when it was not the tag's own name (§5b "Aliases"). */
            matchedAlias: z.string().nullable(),
        })
    ),
    sample: ocrMatchRowSchema.shape.sample,
    decision: z
        .object({
            state: z.enum(nameProposalStates),
            note: z.string().nullable(),
            decidedAt: z.string(),
            /** Items it has been read on since the decision. */
            since: z.number().int(),
            /** Added: what it went to. */
            tag: proposalTagSchema.nullable(),
        })
        .nullable(),
});
export type NameProposal = z.infer<typeof nameProposalSchema>;

export const NAME_PROPOSAL_PAGE_LIMIT = 25;

export const nameProposalQuerySchema = z.object({
    list: nameProposalListSchema.default("waiting"),
    offset: z.coerce.number().int().min(0).default(0),
});
export type NameProposalQuery = z.infer<typeof nameProposalQuerySchema>;

export const nameProposalPageSchema = z.object({
    rows: z.array(nameProposalSchema),
    next: z.number().int().nullable(),
    counts: z.object({
        waiting: z.number().int(),
        tagged: z.number().int(),
        later: z.number().int(),
        notName: z.number().int(),
        added: z.number().int(),
    }),
});
export type NameProposalPage = z.infer<typeof nameProposalPageSchema>;

export const nameProposalAddSchema = z.object({
    key: z.string().min(1).max(64),
    /** A new performer or source, or a performer or source that exists. */
    target: z.union([
        z.object({ kind: z.enum(["performer", "source"]) }),
        z.object({ tagId: z.string().min(1) }),
    ]),
    /** The primary name. For an existing tag, a name other than its own renames it. */
    name: tagNameSchema,
    aliases: z.array(tagNameSchema).max(50),
    /** Misreadings to correct to the handle; those left out are left as read. */
    misreadings: z.array(z.string().max(200)).max(50),
    /** The items the row said: refused if it is read on more by now, as an accept is. */
    expectedCount: z.number().int().min(0),
});
export type NameProposalAddInput = z.infer<typeof nameProposalAddSchema>;

export const nameProposalDecideSchema = z.object({
    key: z.string().min(1).max(64),
    state: z.enum(["later", "notName"]),
    note: z.string().trim().max(500).optional(),
});
export type NameProposalDecideInput = z.infer<typeof nameProposalDecideSchema>;

export const nameProposalKeySchema = z.object({ key: z.string().min(1).max(64) });
export type NameProposalKeyInput = z.infer<typeof nameProposalKeySchema>;

export const nameProposalResultSchema = z.object({
    tagged: z.number().int(),
    tagId: z.string().nullable(),
});
export type NameProposalResult = z.infer<typeof nameProposalResultSchema>;
