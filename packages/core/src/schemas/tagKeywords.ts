import { z } from "zod";

import { describedKinds } from "../domain.js";
import { tagIdListSchema, tagNameSchema, tagPictureSchema } from "./tags.js";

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

/**
 * Adds keywords to some performers or sources by name, which the server resolves as on items, or
 * takes them off by id, since a name may be both the library's and the viewer's own.
 */
export const changeTagKeywordsSchema = z.discriminatedUnion("mode", [
    z.object({
        mode: z.literal("add"),
        tagIds: z.array(z.string().min(1).max(64)).min(1).max(TAG_KEYWORD_SELECTION_LIMIT),
        names: z.array(tagNameSchema).min(1).max(50),
    }),
    z.object({
        mode: z.literal("remove"),
        tagIds: z.array(z.string().min(1).max(64)).min(1).max(TAG_KEYWORD_SELECTION_LIMIT),
        keywordIds: z.array(z.string().min(1).max(64)).min(1).max(50),
    }),
]);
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

/**
 * Where a Tags list looks for a keyword (§6 "Keywords, on them and on their videos"): on the
 * performer or source itself, on the items it is on, or either.
 */
export const tagKeywordsOnSchema = z.enum(["anywhere", "them", "videos"]);
export type TagKeywordsOn = z.infer<typeof tagKeywordsOnSchema>;

/**
 * How many of their items a keyword must be on to count as theirs: any, `KEYWORD_SEVERAL`, or at
 * least half. Says nothing about a keyword put on them directly.
 */
export const tagKeywordAmountSchema = z.enum(["any", "several", "half"]);
export type TagKeywordAmount = z.infer<typeof tagKeywordAmountSchema>;

export const KEYWORD_SEVERAL = 3;

/** A Tags list's keyword filter: having any or all of some, and having none of others. */
export const tagKeywordFilterShape = {
    keywords: tagIdListSchema.optional(),
    keywordMatch: z.enum(["any", "all"]).optional(),
    notKeywords: tagIdListSchema.optional(),
    /** Left out for anywhere. */
    keywordsOn: tagKeywordsOnSchema.optional(),
    /** Left out for any. */
    keywordAmount: tagKeywordAmountSchema.optional(),
};

/** The most of a performer's or source's item keywords a table row names, after their own. */
export const ROW_ITEM_KEYWORDS = 3;

/** A keyword as a table row has it: on them, on some of their items, or both. */
export const rowKeywordSchema = z.object({
    tagId: z.string(),
    name: z.string(),
    onThem: z.boolean(),
    /** How many of their items carry it. */
    items: z.number(),
});
export type RowKeyword = z.infer<typeof rowKeywordSchema>;

/** A keyword that some performers, or sources, have either way, for a Tags list to offer. */
export const reachableKeywordSchema = keywordInUseSchema.omit({ uses: true }).extend({
    /** How many performers, or sources, have it: by each answer to `tagKeywordsOnSchema`. */
    anywhere: z.number(),
    them: z.number(),
    videos: z.number(),
});
export type ReachableKeyword = z.infer<typeof reachableKeywordSchema>;

export const reachableKeywordsResponseSchema = z.object({
    keywords: z.array(reachableKeywordSchema),
});
export type ReachableKeywordsResponse = z.infer<typeof reachableKeywordsResponseSchema>;

/**
 * One change to several ticked tags (§6 "Tidying the vocabulary"): publish the viewer's own, or
 * delete them. There is no merge: folding many into one has no undo and one wrong tick ruins it.
 */
export const tagSelectionChangeSchema = z.object({
    action: z.enum(["publish", "delete"]),
    tagIds: z.array(z.string().min(1).max(64)).min(1).max(TAG_KEYWORD_SELECTION_LIMIT),
});
export type TagSelectionChange = z.infer<typeof tagSelectionChangeSchema>;

export const tagSelectionResultSchema = z.object({
    /** Tags changed, and the distinct items that carried any of them. */
    tags: z.number(),
    affected: z.number(),
    aliasesDropped: z.number().optional(),
});
export type TagSelectionResult = z.infer<typeof tagSelectionResultSchema>;

/** How many items carry any of a selection, counted once each: what its confirmation says. */
export const tagSelectionItemsSchema = z.object({ items: z.number() });
export type TagSelectionItems = z.infer<typeof tagSelectionItemsSchema>;
