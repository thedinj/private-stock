import { z } from "zod";

import { describedKinds } from "../domain.js";
import { tagIdListSchema, tagNameSchema, tagPictureSchema, tagScopeSchema } from "./tags.js";

/**
 * Keywords on performers and sources (§6 "Keywords on performers and sources").
 *
 * The library's keywords and the viewer's own, put on a performer or a source instead of on an
 * item: "retired", or privately "research more". They describe the tag alone; no item gains them.
 */

export const describedKindSchema = z.enum(describedKinds);

/** A keyword on some performers or sources: one tag's own, or a selection's. */
export const carriedKeywordSchema = z.object({
    tagId: z.string(),
    name: z.string(),
    private: z.boolean(),
    /** How many of the tags asked about carry it. */
    count: z.number(),
});
export type CarriedKeyword = z.infer<typeof carriedKeywordSchema>;

/** Most performers or sources one change may cover, and one read may ask about. */
export const TAG_KEYWORD_SELECTION_LIMIT = 200;

export const carriedKeywordsQuerySchema = z.object({
    ids: z.preprocess(
        (value) => (typeof value === "string" ? value.split(",").filter(Boolean) : value),
        z.array(z.string().min(1).max(64)).min(1).max(TAG_KEYWORD_SELECTION_LIMIT)
    ),
});

export const carriedKeywordsResponseSchema = z.object({
    keywords: z.array(carriedKeywordSchema),
});
export type CarriedKeywordsResponse = z.infer<typeof carriedKeywordsResponseSchema>;

/** Adds or removes keywords on some performers or sources. The scope is required, as on items. */
export const changeTagKeywordsSchema = z.object({
    tagIds: z.array(z.string().min(1).max(64)).min(1).max(TAG_KEYWORD_SELECTION_LIMIT),
    names: z.array(tagNameSchema).min(1).max(50),
    scope: tagScopeSchema,
    mode: z.enum(["add", "remove"]),
});
export type ChangeTagKeywordsInput = z.infer<typeof changeTagKeywordsSchema>;

export const changeTagKeywordsResultSchema = z.object({
    /** Assignments made or taken away. */
    changed: z.number(),
});
export type ChangeTagKeywordsResult = z.infer<typeof changeTagKeywordsResultSchema>;

export const keywordsInUseQuerySchema = z.object({ kind: describedKindSchema });

/** A keyword that is on some performers, or some sources, for the filters to offer. */
export const keywordInUseSchema = z.object({
    tagId: z.string(),
    name: z.string(),
    private: z.boolean(),
    /** Its other names, which a search or the section's own box finds it by. */
    aliases: z.array(z.string()),
    /** How many performers, or sources, carry it. */
    uses: z.number(),
});
export type KeywordInUse = z.infer<typeof keywordInUseSchema>;

export const keywordsInUseResponseSchema = z.object({ keywords: z.array(keywordInUseSchema) });
export type KeywordsInUseResponse = z.infer<typeof keywordsInUseResponseSchema>;

/** Performers, or sources, a keyword's own page shows before "See all". */
export const DESCRIBED_TAGS_SHOWN = 12;

/** The performers, or the sources, a keyword is on. */
export const describedTagsSchema = z.object({
    kind: describedKindSchema,
    total: z.number(),
    tags: z.array(
        z.object({ tagId: z.string(), name: z.string(), picture: tagPictureSchema.nullable() })
    ),
});
export type DescribedTags = z.infer<typeof describedTagsSchema>;

/** A Tags list's keyword filter: carrying any or all of some, and carrying none of others. */
export const tagKeywordFilterShape = {
    keywords: tagIdListSchema.optional(),
    keywordMatch: z.enum(["any", "all"]).optional(),
    notKeywords: tagIdListSchema.optional(),
};
