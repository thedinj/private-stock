import {
    FILTER_RULE_LIMIT,
    KEYWORD_SEVERAL,
    isDescribedKind,
    markFilterSchema,
    tagBrowsePictureSchema,
    tagBrowseRatingSchema,
    tagBrowseSharpnessSchema,
    tagBrowseSizeSchema,
    tagBrowseSortSchema,
    tagBrowseYesNoSchema,
    tagIdListSchema,
    tagKeywordAmountSchema,
    tagKeywordsOnSchema,
    tagScopeSchema,
    type DescribedKind,
    type FilterGroup,
    type MarkFilter,
    type TagBrowsePicture,
    type TagBrowseRating,
    type TagBrowseSharpness,
    type TagBrowseSize,
    type TagBrowseSort,
    type TagBrowseYesNo,
    type TagKeywordAmount,
    type TagKeywordsOn,
    type TagScope,
} from "@private-stock/core";

import { facetLabelPlural } from "./facetLabels";
import { describedGroups } from "./keywordPicks";
import { DEFAULT_VIEW, markedTagsHref, viewToParams, type LibraryView } from "./libraryQuery";
import {
    directionField,
    enumField,
    flagField,
    textField,
    type Field,
    type ViewOf,
} from "./urlView";

/**
 * What a Tags page is showing (§6 "Tags"): its search, order and filters, in the address, and
 * the words for each. Pure, so the panel, the chips and the request read one definition.
 */

/** Several of a fixed set, comma-separated; anything else in the address is dropped. */
const choicesField = <T extends string>(param: string, values: readonly T[]): Field<T[]> => {
    const none: T[] = [];

    return {
        param,
        fallback: none,
        parse: (raw) => {
            const named = raw?.split(",") ?? [];
            const chosen = values.filter((value) => named.includes(value));

            return chosen.length > 0 ? chosen : none;
        },
        format: (value) => value.join(","),
    };
};

/** Tag ids, comma-separated, as many as the request takes. */
const idsField = (param: string): Field<string[]> => {
    const none: string[] = [];

    return {
        param,
        fallback: none,
        parse: (raw) => {
            const ids = tagIdListSchema.safeParse(raw ?? "");

            return ids.success && ids.data.length > 0 ? ids.data : none;
        },
        format: (value) => value.join(","),
    };
};

const YES_NO = ["any", ...tagBrowseYesNoSchema.options] as const;

/**
 * Favourites, everything but them, or any (§6 "Favourite tags"): `favorite=yes|no`. `1`, the
 * flag it was until 2026-12-21, still reads as yes, so old links and bookmarks keep working.
 */
const markField = (param: string): Field<"any" | MarkFilter> => ({
    param,
    fallback: "any",
    parse: (raw) => markFilterSchema.parse(raw) ?? "any",
    format: (value) => value,
});

export const tagBrowseFields = {
    search: textField("q"),
    sort: enumField("sort", tagBrowseSortSchema.options, "count"),
    direction: directionField("dir"),
    /**
     * Only the viewer's favourites (§6 "Favourite tags"). A filter rather than pinning them to
     * the top: somebody with three hundred favourite performers would otherwise scroll past
     * all of them to reach anybody else.
     */
    favorite: markField("favorite"),
    /** Those they honored, the same three ways (§6 "Honors"). */
    honored: markField("honored"),
    photos: enumField("photos", YES_NO, "any"),
    clips: enumField("clips", YES_NO, "any"),
    /** Only those nothing carries (§6 "Tidying the vocabulary"). */
    unused: flagField("unused"),
    /** Only performers in a pair waiting on Same person? (§5f), for administrators. */
    duplicates: flagField("duplicates"),
    /** Performers with a name, or without one (§6 "Mystery performers"). */
    named: enumField("named", YES_NO, "any"),
    /** Tags with a web address kept, or with none yet (§6 "A tag's links"). */
    links: enumField("links", YES_NO, "any"),
    size: choicesField("size", tagBrowseSizeSchema.options),
    rating: choicesField("rating", tagBrowseRatingSchema.options),
    /** The library's keywords, or your own (§6 "One keyword box"). */
    scope: enumField("scope", ["any", ...tagScopeSchema.options], "any"),
    /** Which pictures somebody chose, and which still need choosing. */
    picture: enumField("picture", ["any", ...tagBrowsePictureSchema.options], "any"),
    /**
     * How sharp that picture is. Last in the panel and closed, as every row is: a question for
     * an evening of tidying, not for every visit (§6 "How sharp a picture is").
     */
    sharpness: choicesField("sharpness", tagBrowseSharpnessSchema.options),
    /** A performer's or a source's keywords (§6): with any or all of these, and none of those. */
    keywords: idsField("keywords"),
    keywordMatch: enumField("keywordMatch", ["all", "any"], "all"),
    notKeywords: idsField("notKeywords"),
    /** Looked for on them, on their items or on either; and on how many of those items. */
    keywordsOn: enumField("keywordsOn", tagKeywordsOnSchema.options, "anywhere"),
    keywordAmount: enumField("keywordAmount", tagKeywordAmountSchema.options, "any"),
};

export type TagBrowseView = ViewOf<typeof tagBrowseFields>;

/** A sort's name, and what its two directions are called: ascending, then descending. */
export const TAG_SORTS: Record<TagBrowseSort, { label: string; directions?: [string, string] }> = {
    count: { label: "Videos", directions: ["Fewest", "Most"] },
    photos: { label: "Photos", directions: ["Fewest", "Most"] },
    name: { label: "Name", directions: ["A–Z", "Z–A"] },
    recent: { label: "Last tagged", directions: ["Oldest", "Newest"] },
    created: { label: "Date created", directions: ["Oldest", "Newest"] },
    rating: { label: "Your average rating", directions: ["Lowest", "Highest"] },
    clips: { label: "Your clips", directions: ["Fewest", "Most"] },
    favorite: { label: "Favourites", directions: ["Last", "First"] },
    keywordItems: { label: "Videos with the keyword", directions: ["Fewest", "Most"] },
    keywordShare: { label: "Share with the keyword", directions: ["Smallest", "Largest"] },
    reach: { label: "Performers", directions: ["Fewest", "Most"] },
    random: { label: "Shuffle" },
};

/** A sort's name on screen: who a keyword reaches is called what the room calls them (§21). */
export const tagSortLabel = (sort: TagBrowseSort): string =>
    sort === "reach" ? facetLabelPlural("performer") : TAG_SORTS[sort].label;

/** The one keyword a list is filtered by, which its rows then give their figures for. */
export const pickedKeyword = (keywords: readonly string[] | undefined): string | null =>
    keywords?.length === 1 ? keywords[0] : null;

/**
 * The orders a facet's list offers: by a keyword's items only while one keyword is filtered by,
 * and by how many performers have it only for keywords.
 */
export const tagSortsFor = (kind: string, view: TagBrowseView): TagBrowseSort[] =>
    tagBrowseSortSchema.options.filter((sort) =>
        sort === "reach"
            ? kind === "tag"
            : sort === "keywordItems" || sort === "keywordShare"
              ? isDescribedKind(kind) && pickedKeyword(view.keywords) !== null
              : true
    );

export const KEYWORDS_ON_LABELS: Record<TagKeywordsOn, string> = {
    anywhere: "Anywhere",
    them: "On them",
    videos: "On their videos",
};

export const KEYWORD_AMOUNT_LABELS: Record<TagKeywordAmount, string> = {
    any: "Any",
    several: `${KEYWORD_SEVERAL} or more`,
    half: "Half or more",
};

/** Where a keyword was looked for, after "Tagged red"; nothing for anywhere, the usual answer. */
const keywordPlace = ({ keywordsOn, keywordAmount }: TagBrowseView): string => {
    if (keywordsOn === "them") return " on them";

    const videos = {
        any: "their videos",
        several: `${KEYWORD_SEVERAL} or more of their videos`,
        half: "at least half their videos",
    }[keywordAmount];

    if (keywordsOn === "videos") return ` on ${videos}`;

    return keywordAmount === "any" ? "" : ` on them or ${videos}`;
};

/** The questions with a yes and a no. How many videos asks whether there are any. */
export const YES_NO_FILTERS = [
    { key: "photos", label: "Photos", yes: "Has photos", no: "No photos" },
    { key: "clips", label: "Clips", yes: "Has clips", no: "No clips" },
] as const;

/** Performers with a name, or known only by a label (§6 "Mystery performers"). */
export const NAMED_LABELS: Record<TagBrowseYesNo, string> = { yes: "Named", no: "Unnamed" };

/** Tags with web addresses of their own, or none (§6 "A tag's links"). */
export const LINKS_LABELS: Record<TagBrowseYesNo, string> = { yes: "Has links", no: "No links" };

/** Whose a keyword is. */
export const SCOPE_LABELS: Record<TagScope, string> = { public: "Shared", private: "Private" };

export const SIZE_LABELS: Record<TagBrowseSize, string> = {
    none: "No videos",
    one: "1 video",
    few: "2–9 videos",
    some: "10–49 videos",
    many: "50+ videos",
};

export const RATING_LABELS: Record<TagBrowseRating, string> = {
    high: "4★ and up",
    middle: "3★ to 4★",
    low: "Under 3★",
    none: "Fewer than 3 rated",
};

export const PICTURE_LABELS: Record<TagBrowsePicture, string> = {
    video: "Chosen, from a video",
    photo: "Chosen, from a photo",
    auto: "Automatic",
    none: "Stand-in",
};

export const SHARPNESS_LABELS: Record<TagBrowseSharpness, string> = {
    sharp: "Sharp",
    soft: "Soft",
    grainy: "Grainy",
};

/** A yes/no answer as the request carries it: absent for "any". */
export const answered = (value: "any" | TagBrowseYesNo): TagBrowseYesNo | undefined =>
    value === "any" ? undefined : value;

export interface TagFilterChip {
    id: string;
    label: string;
    /** The change that removes just this one. */
    clear: Partial<TagBrowseView>;
}

/** Every filter in force, in the panel's order. The search is in its own box. */
export const activeTagFilters = (
    view: TagBrowseView,
    /** What the keywords are called, for whoever shows the chips. */
    keywordName: (id: string) => string | undefined = () => undefined
): TagFilterChip[] => [
    ...(view.keywords.length === 0
        ? []
        : [
              {
                  id: "keywords",
                  label: `Tagged ${view.keywords
                      .map((id) => keywordName(id) ?? "an unavailable keyword")
                      .join(view.keywordMatch === "all" ? " and " : " or ")}${keywordPlace(view)}`,
                  clear: { keywords: NO_TAG_FILTERS.keywords },
              },
          ]),
    ...view.notKeywords.map((id) => ({
        id: `notKeywords:${id}`,
        label: `Not tagged ${keywordName(id) ?? "an unavailable keyword"}${keywordPlace(view)}`,
        clear: { notKeywords: view.notKeywords.filter((other) => other !== id) },
    })),
    ...(view.unused ? [{ id: "unused", label: "Unused", clear: { unused: false } }] : []),
    ...(view.duplicates
        ? [{ id: "duplicates", label: "Possible duplicates", clear: { duplicates: false } }]
        : []),
    ...(view.named === "any"
        ? []
        : [{ id: "named", label: NAMED_LABELS[view.named], clear: { named: "any" as const } }]),
    ...(view.links === "any"
        ? []
        : [{ id: "links", label: LINKS_LABELS[view.links], clear: { links: "any" as const } }]),
    ...(view.scope === "any"
        ? []
        : [{ id: "scope", label: SCOPE_LABELS[view.scope], clear: { scope: "any" as const } }]),
    ...(view.favorite === "any"
        ? []
        : [
              {
                  id: "favorite",
                  label: view.favorite === "yes" ? "Favourites" : "Not favourites",
                  clear: { favorite: "any" as const },
              },
          ]),
    ...(view.honored === "any"
        ? []
        : [
              {
                  id: "honored",
                  label: view.honored === "yes" ? "Honours" : "Without honours",
                  clear: { honored: "any" as const },
              },
          ]),
    ...YES_NO_FILTERS.flatMap(({ key, yes, no }) =>
        view[key] === "any"
            ? []
            : [{ id: key, label: view[key] === "yes" ? yes : no, clear: { [key]: "any" } }]
    ),
    ...view.size.map((size) => ({
        id: `size:${size}`,
        label: SIZE_LABELS[size],
        clear: { size: view.size.filter((other) => other !== size) },
    })),
    ...view.rating.map((rating) => ({
        id: `rating:${rating}`,
        label: rating === "none" ? RATING_LABELS.none : `Rated ${RATING_LABELS[rating]}`,
        clear: { rating: view.rating.filter((other) => other !== rating) },
    })),
    ...(view.picture === "any"
        ? []
        : [
              {
                  id: "picture",
                  label: `Picture: ${PICTURE_LABELS[view.picture].toLowerCase()}`,
                  clear: { picture: "any" as const },
              },
          ]),
    ...view.sharpness.map((sharpness) => ({
        id: `sharpness:${sharpness}`,
        label: `Picture ${SHARPNESS_LABELS[sharpness].toLowerCase()}`,
        clear: { sharpness: view.sharpness.filter((other) => other !== sharpness) },
    })),
];

/**
 * The one mark a list is asked by, when that is all it is asked: a question the library's own chip
 * holds live and without a limit, whatever the number of tags. Null for anything else.
 */
export const onlyMark = (view: TagBrowseView): "favorite" | "honored" | null => {
    const [only, ...others] = activeTagFilters(view);

    if (others.length > 0 || view.search.trim()) return null;
    if (only?.id === "honored" && view.honored === "yes") return "honored";

    return only?.id === "favorite" && view.favorite === "yes" ? "favorite" : null;
};

/** No filters: the search, the order and the layout are not filters, and stay. */
export const NO_TAG_FILTERS = {
    favorite: "any",
    honored: "any",
    photos: "any",
    clips: "any",
    unused: false,
    duplicates: false,
    named: "any",
    links: "any",
    scope: "any",
    size: tagBrowseFields.size.fallback,
    rating: tagBrowseFields.rating.fallback,
    picture: "any",
    sharpness: tagBrowseFields.sharpness.fallback,
    keywords: tagBrowseFields.keywords.fallback,
    keywordMatch: "all",
    notKeywords: tagBrowseFields.notKeywords.fallback,
    keywordsOn: "anywhere",
    keywordAmount: "any",
} satisfies Partial<TagBrowseView>;

/** The most tags "Open as a grid" can hold: what one filter group can. */
export const TAG_GRID_LIMIT = FILTER_RULE_LIMIT;

/**
 * Asked by the keywords on them and by nothing else: the library's own filter, live and without a
 * limit (§6). One that looks at their items too has no such filter -- "everything by whoever has a
 * beach video" -- so its grid names the tags.
 */
export const asksOwnKeywordsOnly = (view: TagBrowseView): boolean =>
    view.keywordsOn === "them" &&
    view.keywords.length > 0 &&
    !view.search.trim() &&
    activeTagFilters(view).every(({ id }) => id === "keywords" || id.startsWith("notKeywords:"));

/**
 * A list of the performers, or sources, that have a keyword (§6): those it is on, or those whose
 * videos it is on, the most first.
 */
export const keywordListHref = (
    kind: DescribedKind,
    keywordId: string,
    on: TagKeywordsOn
): string =>
    `/tags/${kind}s?${new URLSearchParams({
        keywords: keywordId,
        ...(on === "anywhere" ? {} : { keywordsOn: on }),
        ...(on === "videos" ? { sort: "keywordItems" } : {}),
    })}`;

/** Videos and photos and nothing else, for the All tab, which also holds clips and stills. */
const ITEMS_ONLY: FilterGroup = {
    match: "any",
    rules: [
        { t: "kind", value: "video" },
        { t: "kind", value: "image" },
    ],
};

/**
 * The grid of the items carrying both, on the tab that holds them all: a count of videos and
 * photos has to open that many, and the grid shows videos alone unless asked (§14e).
 */
export const togetherHref = (
    tagId: string,
    otherId: string,
    has: { videos: boolean; photos: boolean }
): string =>
    `/?${viewToParams({
        ...DEFAULT_VIEW,
        mode: "grid",
        tags: [tagId, otherId],
        ...(has.videos && has.photos
            ? { kind: "all" as const, groups: [ITEMS_ONLY] }
            : { kind: has.photos ? ("image" as const) : ("video" as const) }),
    })}`;

/**
 * Your clips under a tag, as its counts count them (§14e "Tag pages count your clips"): tagged
 * themselves, or cut from a video that is.
 */
export const tagClipsView = (tagId: string): LibraryView => ({
    ...DEFAULT_VIEW,
    mode: "grid",
    kind: "clip",
    tags: [tagId],
    orVideo: true,
});

export const tagClipsHref = (tagId: string): string => `/?${viewToParams(tagClipsView(tagId))}`;

/** Which tabs a row's items are on. */
export const itemsOf = (row: { videoCount: number; imageCount: number }) => ({
    videos: row.videoCount > 0,
    photos: row.imageCount > 0,
});

/**
 * The library showing everything the listed tags are on, any of them (§14e).
 *
 * Favourites alone, or honors, is the panel's own chip, which has no limit and keeps up with the
 * marks. Anything else names the tags, the first `TAG_GRID_LIMIT` in the list's order.
 *
 * Opens on the kind the list was narrowed to: the grid shows videos unless asked (§14e), which
 * for tags with none would be an empty page.
 */
export const tagGridHref = (kind: string, view: TagBrowseView, tagIds: string[]): string => {
    const only = onlyMark(view);

    if (only) return markedTagsHref(kind, only === "honored" ? "honoredTags" : "favTags");

    if (isDescribedKind(kind) && asksOwnKeywordsOnly(view)) {
        return `/?${viewToParams({
            ...DEFAULT_VIEW,
            mode: "grid",
            groups: describedGroups(kind, {
                with: view.keywords,
                without: view.notKeywords,
                match: view.keywordMatch,
            }),
        })}`;
    }

    const ids = tagIds.slice(0, TAG_GRID_LIMIT);
    const onlyWithout = view.size.length > 0 && view.size.every((size) => size === "none");
    const gridKind = !onlyWithout ? "video" : view.photos !== "no" ? "image" : "clip";

    return `/?${viewToParams({
        ...DEFAULT_VIEW,
        mode: "grid",
        kind: gridKind,
        // One tag is a plain pick, the shape the panel keeps it in (`normalizeTagLogic`).
        ...(ids.length === 1
            ? { tags: ids }
            : {
                  groups: [
                      {
                          match: "any" as const,
                          facet: kind,
                          rules: ids.map((id) => ({ t: "tag" as const, id })),
                      },
                  ],
              }),
    }).toString()}`;
};
