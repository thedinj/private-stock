import { z } from "zod";

import { mediaKindSchema, sortDirectionSchema, type SortDirection } from "../domain.js";
import type { FilterGroup } from "./filterLogic.js";
import { markFilterSchema, mediaListItemSchema } from "./media.js";
import {
    carriedKeywordSchema,
    describedTagsSchema,
    rowKeywordSchema,
    tagKeywordFilterShape,
} from "./tagKeywords.js";
import { facetKindSchema, shownTagPictureSchema, tagScopeSchema, tagSchema } from "./tags.js";

/**
 * Looking at a vocabulary rather than curating it (§6 "Tags").
 *
 * Its own file because it joins the two halves: a browse row carries items as well as a tag,
 * and `media.ts` already imports `tags.ts`, so putting this in either would make them import
 * each other.
 */

export const tagBrowseSortSchema = z.enum([
    /** Videos, then photos, then clips. */
    "count",
    "photos",
    "name",
    /** When an item was last given it. */
    "recent",
    /** When the tag was coined. */
    "created",
    "rating",
    /** The viewer's own clips, by their own tags or their video's. */
    "clips",
    /** The viewer's own marks: honors, then the other favorites, then the rest. */
    "favorite",
    /** Performers or sources, by how many of their items have the one keyword filtered by. */
    "keywordItems",
    /** The same, by how much of theirs that is. */
    "keywordShare",
    /** Keywords, by how many performers have them, on them or on their items. */
    "reach",
    "random",
]);
export type TagBrowseSort = z.infer<typeof tagBrowseSortSchema>;

/** The direction a sort runs in unless reversed. */
export const tagBrowseNaturalDirection = (sort: TagBrowseSort): SortDirection =>
    sort === "name" ? "asc" : "desc";

/**
 * Whose choice the picture on a tag is (§6 "A tag's picture"): somebody's, from a video or from a
 * photo; the app's own, an automatic picture; or none at all, the strip's first item standing in.
 */
export const tagBrowsePictureSchema = z.enum(["video", "photo", "auto", "none"]);
export type TagBrowsePicture = z.infer<typeof tagBrowsePictureSchema>;

/**
 * How sharp the picture a tag shows is, by the source pixels its crop spans (`pictureSharpness`).
 * A stand-in, and a picture whose source was purged before it was measured, are none of these.
 */
export const tagBrowseSharpnessSchema = z.enum(["sharp", "soft", "grainy"]);
export type TagBrowseSharpness = z.infer<typeof tagBrowseSharpnessSchema>;

/** A question about a tag with two answers; leaving it out is the third, "either". */
export const tagBrowseYesNoSchema = z.enum(["yes", "no"]);
export type TagBrowseYesNo = z.infer<typeof tagBrowseYesNoSchema>;

/** How many videos carry it: none, 1, 2 to 9, 10 to 49, 50 and up. */
export const tagBrowseSizeSchema = z.enum(["none", "one", "few", "some", "many"]);
export type TagBrowseSize = z.infer<typeof tagBrowseSizeSchema>;

/** The viewer's average rating of its videos: 4★ and up, 3★ to 4★, under 3★, or no average. */
export const tagBrowseRatingSchema = z.enum(["high", "middle", "low", "none"]);
export type TagBrowseRating = z.infer<typeof tagBrowseRatingSchema>;

/**
 * How many of a tag's videos the viewer must have rated before it has an average at all. One
 * five-star video would otherwise put its tag above everybody's.
 */
export const TAG_RATING_MINIMUM = 3;

/** A flag in the address: `1`, or left out. */
const flag = z.preprocess((value) => value === "1" || value === true, z.boolean()).optional();

/** Several answers to one question, comma-separated: any of them will do. */
const listOf = <T extends z.ZodType>(item: T) =>
    z.preprocess(
        (value) => (typeof value === "string" ? value.split(",").filter(Boolean) : value),
        z.array(item).optional()
    );

/**
 * How many rows a browse page holds.
 *
 * Small on purpose: each row carries a filmstrip, so a page is thirty tags and a few hundred
 * thumbnails, which is already more than a phone draws at once.
 */
export const TAG_BROWSE_PAGE_SIZE = 30;

/**
 * Thumbnails per row: the mosaic's one large and seven small. The row shows as many as fit; this
 * is the most it can ask for.
 */
export const TAG_STRIP_LENGTH = 8;

export const tagBrowseQuerySchema = z.object({
    kind: facetKindSchema,
    /** Only the library's, or only the viewer's own (§6). Left out for both. */
    scope: tagScopeSchema.optional(),
    search: z.string().trim().max(200).optional(),
    sort: tagBrowseSortSchema.default("count"),
    /** Left out for the sort's own (`tagBrowseNaturalDirection`). */
    direction: sortDirectionSchema.optional(),
    page: z.coerce.number().int().min(0).default(0),
    /**
     * The viewer's favourites, or everything but them (§6 "Favourite tags"): `yes`, `no`, or
     * left out. `1`, the flag it was until 2026-12-21, still reads as `yes`.
     */
    favorite: markFilterSchema,
    /** Those the viewer has honored, or everything but them (§6 "Honors"), the same way. */
    honored: markFilterSchema,
    /** Only tags whose picture came this way. */
    picture: tagBrowsePictureSchema.optional(),
    /** By how sharp that picture is: any of those named. */
    sharpness: listOf(tagBrowseSharpnessSchema),
    /** Whether it is on any photos, or clips of the viewer's; `size` asks about videos. */
    photos: tagBrowseYesNoSchema.optional(),
    clips: tagBrowseYesNoSchema.optional(),
    /** Whether they have a name, for performers (§6 "Mystery performers"). */
    named: tagBrowseYesNoSchema.optional(),
    /** Whether any web address is kept with it (§6 "A tag's links"). */
    links: tagBrowseYesNoSchema.optional(),
    /** By how many videos carry it. */
    size: listOf(tagBrowseSizeSchema),
    /** By the viewer's average rating of its videos. */
    rating: listOf(tagBrowseRatingSchema),
    /** By the keywords on them, for performers and sources (§6). */
    ...tagKeywordFilterShape,
    /**
     * Which thumbnails each row shows.
     *
     * The client's, not the server's: it is the day unless somebody pressed reshuffle, and it
     * lives in the address so Back from a profile returns to the strips that were there.
     */
    seed: z.coerce.number().int().min(0).max(2_147_483_647),
    /**
     * The tags nothing carries, which every other list leaves out (§6 "Tidying the vocabulary").
     * Unused by anybody, not merely unseen by this viewer: these are offered for deletion.
     */
    unused: flag,
    /**
     * Performers in a pair waiting on Same person? (§5f "One person, two tags"). Administrators
     * only, as the pairs are; nobody else's request is narrowed by it.
     */
    duplicates: flag,
    /** Whether each row names its keywords: the table's column, and nobody else's cost. */
    rowKeywords: flag,
});
export type TagBrowseQuery = z.infer<typeof tagBrowseQuerySchema>;

export const tagBrowseRowSchema = z.object({
    tag: tagSchema,
    /**
     * The viewer's own mark, on the row rather than on `tagSchema`: every picker and table
     * shares that one, and favourites are a Tags-area thing for now (§6 "Favourite tags").
     */
    favorite: z.boolean(),
    videoCount: z.number(),
    imageCount: z.number(),
    /** The viewer's own clips, by their own tags or their video's (§14e "What a kind is"). */
    clipCount: z.number(),
    /** The viewer's average rating of its videos; null under `TAG_RATING_MINIMUM` ratings. */
    averageRating: z.number().nullable(),
    /** When something was last given it, and when it was coined. */
    lastTaggedAt: z.string().nullable(),
    createdAt: z.string(),
    /** A few of its items, in the seed's order, already filtered to what the viewer may see. */
    strip: z.array(mediaListItemSchema),
    /**
     * Where exactly one keyword is filtered by: whether it is on this performer or source, and on
     * how many of their videos and photos. Null otherwise.
     */
    picked: z.object({ onThem: z.boolean(), items: z.number() }).nullable(),
    /** Their keywords: their own, then those most on their items. Null unless asked for. */
    keywords: z.array(rowKeywordSchema).nullable(),
    /** A keyword's performers and sources, on them or on their items; null for anything else. */
    reach: z.object({ performer: z.number(), source: z.number() }).nullable(),
});
export type TagBrowseRow = z.infer<typeof tagBrowseRowSchema>;

export const tagBrowseResponseSchema = z.object({
    rows: z.array(tagBrowseRowSchema),
    /** The figures beside the list, with its first page only: a second walk of the whole facet. */
    tally: z
        .object({
            total: z.number(),
            /** Everything the list could hold, with nothing searched for or filtered. */
            unfiltered: z.number(),
            /**
             * How many tags each answer in the filter panel would leave, keyed `question:answer`
             * ("videos:no"). Counted with every filter but that question's own, so an answer
             * beside a chosen one says what it would add.
             */
            counts: z.record(z.string(), z.number()),
        })
        .nullable(),
    page: z.number(),
    hasMore: z.boolean(),
});
export type TagBrowseResponse = z.infer<typeof tagBrowseResponseSchema>;

export const tagProfileQuerySchema = z.object({
    seed: z.coerce.number().int().min(0).max(2_147_483_647),
});

/**
 * How many of a facet's companions get a strip of the items they share.
 *
 * Only the facets a page shows as strips have one (`companionPlan`). Sixteen strips would put a
 * hundred thumbnails between the picture and the shelves, and the tags found most with this one
 * are the ones worth seeing.
 */
export const COMPANION_STRIPS = 6;

/** The most shared of each facet that a tag's page names: people, sources and keywords alike. */
export const COMPANIONS_PER_KIND = 6;

/**
 * How many of each facet, most shared first, are weighed for "most of theirs" (`mostOf`).
 *
 * A share needs each candidate's own count, which is a second walk of their items; forty keeps
 * that walk bounded while reaching well past anybody the shared count alone would have named.
 */
export const COMPANION_SHARE_POOL = 40;

/** The people, and the sources, a keyword's page names before "See all". */
export const KEYWORD_COMPANIONS = 12;

/** Fewer items in common than this and a share says little: one of one is not "mostly". */
export const COMPANION_SHARE_MIN = 3;

/**
 * What a tag's page asks of each facet found on its items (§6 "Found with").
 *
 * The relationship is not the same in every direction. On a performer's page the people they
 * appear with are companions, a source is where they work and a keyword is what their items are
 * like. On a source's page the question is who is there; on a keyword's, who is most known for it
 * and where it comes from. So:
 *
 * - `strips`: its most shared get a strip of the items in common. People always (the day's
 *   "With …" shelf is always a person), and keywords on a performer's or a source's page, where
 *   one is shown at a time as a shelf.
 * - `mostOf`: also rank it by how much of the companion's own items this tag is ("9 of 11"):
 *   people on a source's page.
 * - `totals`: the most shared say how many items of their own they have ("3 of 12"): people and
 *   sources on a keyword's page (or any other facet's).
 * - `shown`: how many are named. A performer's and a source's keywords are all of those weighed,
 *   since the page folds the rest away.
 */
export const companionPlan = (
    pageKind: string,
    companionKind: string
): { strips: boolean; mostOf: boolean; totals: boolean; shown: number } => {
    const keywordLike = pageKind !== "performer" && pageKind !== "source";
    const totals = keywordLike && (companionKind === "performer" || companionKind === "source");
    const theirKeywords = companionKind === "tag" && !keywordLike;

    return {
        strips: companionKind === "performer" || theirKeywords,
        mostOf: companionKind === "performer" && pageKind === "source",
        totals,
        shown: totals
            ? KEYWORD_COMPANIONS
            : theirKeywords
              ? COMPANION_SHARE_POOL
              : COMPANIONS_PER_KIND,
    };
};

export const tagCompanionSchema = z.object({
    tagId: z.string(),
    name: z.string(),
    kind: facetKindSchema,
    /** Items carrying both, and how many of those are photos. */
    shared: z.number(),
    photos: z.number(),
    /**
     * The companion's own items the viewer can see, where the page says how much of them this tag
     * is ("9 of 11"); null elsewhere.
     */
    total: z.number().nullable(),
    /** On a keyword's page, whether the keyword is also on this performer or source itself. */
    onThem: z.boolean(),
    /** Their picture: a person's portrait, anything else's frame. */
    picture: shownTagPictureSchema.nullable(),
    /**
     * A few of the items carrying both, in the seed's order. Only the first `COMPANION_STRIPS` of
     * a facet whose plan has strips have one; empty for the rest.
     */
    strip: z.array(mediaListItemSchema),
});
export type TagCompanion = z.infer<typeof tagCompanionSchema>;

/** One facet found on a tag's items, both ways round. */
export const companionFacetSchema = z.object({
    kind: facetKindSchema,
    /** How many of the facet share anything with it: more than `mostShared` names, often. */
    found: z.number(),
    /** The most shared, most first. */
    mostShared: z.array(tagCompanionSchema),
    /**
     * Those this tag is most of, by share of their own items, with `total` set; only at least
     * `COMPANION_SHARE_MIN` in common. Empty unless the page's plan asks it of this facet.
     */
    mostOf: z.array(tagCompanionSchema),
});
export type CompanionFacet = z.infer<typeof companionFacetSchema>;

/**
 * What else is on a tag's items, asked for on its own (§6 "Found with", §20).
 *
 * Not part of the profile: the page draws without it, and it is fetched only once the tag's
 * own content is on screen and the sections -- or the day's "With …" shelf -- are near the
 * viewport.
 */
export const tagCompanionsResponseSchema = z.object({
    facets: z.array(companionFacetSchema),
});
export type TagCompanionsResponse = z.infer<typeof tagCompanionsResponseSchema>;

/** One histogram: how many videos the viewer rated 1★ to 5★, in that order, and their mean. */
const ratingCountsSchema = z.object({
    counts: z.array(z.number()).length(5),
    rated: z.number(),
    average: z.number().nullable(),
});

/**
 * The viewer's ratings of a tag's videos (§6 "A tag's ratings"). Descriptive, like Insights (§14i): what the person already said, never a guess.
 * Videos only, the grid's population, so a column opens the set it counts.
 */
export const tagRatingsSchema = z.object({
    mine: ratingCountsSchema.extend({
        /** Of the tag's videos, never watched. */
        unwatched: z.number(),
        /** The latest view of any of them, or null for never. */
        lastViewedAt: z.string().nullable(),
    }),
});
export type TagRatings = z.infer<typeof tagRatingsSchema>;

/**
 * The viewer's ratings of every video in the room they can see: the ghost a tag's columns are
 * drawn against, and "your usual". The same for every tag, so asked for once and on its own.
 */
export const roomRatingsSchema = ratingCountsSchema;
export type RoomRatings = z.infer<typeof roomRatingsSchema>;

/** Thumbnails on a tag's peek card. */
export const TAG_PEEK_STRIP = 4;

/**
 * A tag at a glance, for the card that opens over its name (§6 "A tag's peek card"): who or
 * what it is, the viewer's ratings of it, and their best-rated few.
 */
export const tagPeekSchema = z.object({
    tag: tagSchema,
    favorite: z.boolean(),
    videoCount: z.number(),
    imageCount: z.number(),
    clipCount: z.number(),
    ratings: tagRatingsSchema,
    /** The viewer's top-rated videos of it, topped up from the tag's shuffle. */
    strip: z.array(mediaListItemSchema),
});
export type TagPeek = z.infer<typeof tagPeekSchema>;

/**
 * The shelves a tag's page can show (§6 "A tag's shelves").
 *
 * Each is a question the library grid already answers, so its heading opens that grid. "With"
 * is the day's companion: the profile names its place, and the page fills it from "Found with",
 * which is asked for on its own (`tagCompanionsResponseSchema`).
 */
export const tagShelfIdSchema = z.enum([
    "recent",
    "unwatched",
    "rediscover",
    "with",
    "upright",
    "quick",
    "topRated",
    "sharpOrSmooth",
    "hearts",
    "toRate",
    "photos",
]);
export type TagShelfId = z.infer<typeof tagShelfIdSchema>;

export const tagShelfSchema = z.object({
    id: tagShelfIdSchema,
    /** No item another shelf shows, but for `WHOLE_TRUTH_SHELVES`. Empty only for "with". */
    items: z.array(mediaListItemSchema),
});
export type TagShelf = z.infer<typeof tagShelfSchema>;

/** One tag's page: who or what it is, and a first look at what carries it. */
export const tagProfileSchema = z.object({
    tag: tagSchema,
    favorite: z.boolean(),
    videoCount: z.number(),
    imageCount: z.number(),
    /** The viewer's own clips, by their own tags or their video's (§14e). */
    clipCount: z.number(),
    /**
     * One of its items, standing in beside the name for a tag with no picture of its own. Null
     * when it has one, or when nothing visible carries it.
     */
    standIn: mediaListItemSchema.nullable(),
    ratings: tagRatingsSchema,
    /** When the newest of what it shows came into the library, for the ledger. */
    latestAddedAt: z.string().nullable(),
    /** In page order: Recently added, the day's mix (`tagShelfMix`), then its photos. */
    shelves: z.array(tagShelfSchema),
    /** The keywords on this performer or source; empty for any other tag. */
    keywords: z.array(carriedKeywordSchema),
    /** The performers and sources this keyword is on; empty for any other tag. */
    describes: z.array(describedTagsSchema),
});
export type TagProfile = z.infer<typeof tagProfileSchema>;

/**
 * One of the three prints at the top of a tag's page (§6 "A tag's prints").
 *
 * `frame` says what there is to draw. `ready`: `url` is the print. `exact` and `tile`: the print is
 * the frame at `atMs`, read from the original when it is drawn, and `url` is only what to show if
 * that fails. `tile` marks a moment found on a sprite tile, whose real frame is looked up first
 * (§9 "What a tile shows").
 */
export const tagPrintSchema = z.object({
    /** Unique among a page's prints: one item can give two. */
    key: z.string(),
    /** Null for somebody's own picture whose item has been purged. */
    mediaId: z.string().nullable(),
    kind: mediaKindSchema,
    title: z.string(),
    /** On a keyword's page, whose picture this is: it is named, and opens their page. */
    person: z
        .object({ tagId: z.string(), name: z.string(), kind: z.enum(["performer", "source"]) })
        .nullable(),
    why: z.enum(["still", "clip", "loved", "other"]),
    frame: z.enum(["ready", "exact", "tile"]),
    url: z.string().nullable(),
    /** The sprite tile at its moment, to show while its frame is read; null if there is none. */
    previewUrl: z.string().nullable(),
    /** A still as it was taken, for a dense screen; null for anything else. */
    fullUrl: z.string().nullable(),
    width: z.number().nullable(),
    height: z.number().nullable(),
    /** Where the print opens its video; null for a cover or a photograph. */
    atMs: z.number().nullable(),
    /** The middle of the face to keep in view, as fractions of the picture. */
    focus: z.object({ x: z.number(), y: z.number() }).nullable(),
});
export type TagPrint = z.infer<typeof tagPrintSchema>;

export const tagPrintsResponseSchema = z.object({
    /** Left to right, at most three. Empty when nothing visible carries the tag. */
    prints: z.array(tagPrintSchema),
});
export type TagPrintsResponse = z.infer<typeof tagPrintsResponseSchema>;

/**
 * The "Sharp & smooth" shelf on a tag's page: above 1080p, or above 30 fps.
 *
 * One "any of" group rather than two flat bounds, which would AND. The bounds are the panel's
 * band edges (`ranges.ts`): 1440 is where the tier above 1080p starts, and 31 sits in the gap
 * past 29.97 and 30, so a phone's 30.02 average is not counted as smooth. The page's "See all"
 * sends the same group, so the shelf is that grid's first page.
 */
export const SHARP_OR_SMOOTH: FilterGroup = {
    match: "any",
    rules: [
        { t: "measure", measure: "resolution", min: 1_440 },
        { t: "measure", measure: "fps", min: 31 },
    ],
};

/**
 * Which kind a tag's page shows: its videos, or its photos when it has no videos (§14e "Videos
 * unless you ask"). The server fills the shelves with it and the page builds its links with it,
 * so the two cannot disagree; the photos of a tag that has videos are one click away on its
 * counts.
 */
export const tagProfileKind = (counts: Pick<TagProfile, "videoCount">): "video" | "image" =>
    counts.videoCount > 0 ? "video" : "image";

/**
 * The viewer's own marks on a tag (§6 "Favourite tags", "Honors"). Not a ChangeLog edit: it is
 * private. Honors imply the heart, so honoring something while taking its heart off is refused
 * rather than guessed at.
 */
export const userTagPatchSchema = z
    .object({
        favorite: z.boolean().optional(),
        honored: z.boolean().optional(),
    })
    .refine((patch) => patch.favorite !== undefined || patch.honored !== undefined, {
        message: "Nothing to change",
    })
    .refine((patch) => !(patch.honored === true && patch.favorite === false), {
        message: "Honours keep the heart",
    });
export type UserTagPatch = z.infer<typeof userTagPatchSchema>;

/** A tag's marks as they stand after a change. */
export const userTagMarksSchema = z.object({
    favorite: z.boolean(),
    honored: z.boolean(),
});
export type UserTagMarks = z.infer<typeof userTagMarksSchema>;

/**
 * Every tag the viewer has honored in one room. Its own small answer rather than a field on each
 * row, card and chart that names a tag: there are about ten, and any heart can look itself up.
 */
export const honoredTagsResponseSchema = z.object({
    tags: z.array(z.object({ tagId: z.string(), kind: z.string() })),
});
export type HonoredTagsResponse = z.infer<typeof honoredTagsResponseSchema>;
