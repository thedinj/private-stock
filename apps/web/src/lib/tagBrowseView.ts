import {
    FILTER_RULE_LIMIT,
    isDescribedKind,
    markFilterSchema,
    tagBrowsePictureSchema,
    tagBrowseRatingSchema,
    tagBrowseSharpnessSchema,
    tagBrowseSizeSchema,
    tagBrowseSortSchema,
    tagBrowseYesNoSchema,
    tagIdListSchema,
    type MarkFilter,
    type TagBrowsePicture,
    type TagBrowseRating,
    type TagBrowseSharpness,
    type TagBrowseSize,
    type TagBrowseSort,
    type TagBrowseYesNo,
} from "@private-stock/core";

import { describedGroups } from "./keywordPicks";
import { DEFAULT_VIEW, favoriteTagsHref, viewToParams } from "./libraryQuery";
import { directionField, enumField, textField, type Field, type ViewOf } from "./urlView";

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
    videos: enumField("videos", YES_NO, "any"),
    photos: enumField("photos", YES_NO, "any"),
    clips: enumField("clips", YES_NO, "any"),
    /** Performers with a name, or without one (§6 "Mystery performers"). */
    named: enumField("named", YES_NO, "any"),
    size: choicesField("size", tagBrowseSizeSchema.options),
    rating: choicesField("rating", tagBrowseRatingSchema.options),
    /** Which pictures somebody chose, and which still need choosing. */
    picture: enumField("picture", ["any", ...tagBrowsePictureSchema.options], "any"),
    /**
     * How sharp that picture is. Last in the panel and closed, as every row is: a question for
     * an evening of tidying, not for every visit (§6 "How sharp a picture is").
     */
    sharpness: choicesField("sharpness", tagBrowseSharpnessSchema.options),
    /** A performer's or a source's own keywords (§6): with any or all of these, and none of those. */
    keywords: idsField("keywords"),
    keywordMatch: enumField("keywordMatch", ["all", "any"], "all"),
    notKeywords: idsField("notKeywords"),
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
    random: { label: "Shuffle" },
};

/** The three questions with a yes and a no. */
export const YES_NO_FILTERS = [
    { key: "videos", label: "Videos", yes: "Has videos", no: "No videos" },
    { key: "photos", label: "Photos", yes: "Has photos", no: "No photos" },
    { key: "clips", label: "Clips", yes: "Has clips", no: "No clips" },
] as const;

/** Performers with a name, or known only by a label (§6 "Mystery performers"). */
export const NAMED_LABELS: Record<TagBrowseYesNo, string> = { yes: "Named", no: "Unnamed" };

export const SIZE_LABELS: Record<TagBrowseSize, string> = {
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
                      .join(view.keywordMatch === "all" ? " and " : " or ")}`,
                  clear: { keywords: NO_TAG_FILTERS.keywords },
              },
          ]),
    ...view.notKeywords.map((id) => ({
        id: `notKeywords:${id}`,
        label: `Not tagged ${keywordName(id) ?? "an unavailable keyword"}`,
        clear: { notKeywords: view.notKeywords.filter((other) => other !== id) },
    })),
    ...(view.named === "any"
        ? []
        : [{ id: "named", label: NAMED_LABELS[view.named], clear: { named: "any" as const } }]),
    ...(view.favorite === "any"
        ? []
        : [
              {
                  id: "favorite",
                  label: view.favorite === "yes" ? "Favourites" : "Not favourites",
                  clear: { favorite: "any" as const },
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

/** No filters: the search, the order and the layout are not filters, and stay. */
export const NO_TAG_FILTERS = {
    favorite: "any",
    videos: "any",
    photos: "any",
    clips: "any",
    named: "any",
    size: tagBrowseFields.size.fallback,
    rating: tagBrowseFields.rating.fallback,
    picture: "any",
    sharpness: tagBrowseFields.sharpness.fallback,
    keywords: tagBrowseFields.keywords.fallback,
    keywordMatch: "all",
    notKeywords: tagBrowseFields.notKeywords.fallback,
} satisfies Partial<TagBrowseView>;

/** The most tags "Open as a grid" can hold: what one filter group can. */
export const TAG_GRID_LIMIT = FILTER_RULE_LIMIT;

/**
 * The library showing everything the listed tags are on, any of them (§14e).
 *
 * Favourites alone is the panel's own Favourites chip, which has no limit and keeps up with the
 * marks. Anything else names the tags, the first `TAG_GRID_LIMIT` in the list's order.
 *
 * Opens on the kind the list was narrowed to: the grid shows videos unless asked (§14e), which
 * for tags with none would be an empty page.
 */
export const tagGridHref = (kind: string, view: TagBrowseView, tagIds: string[]): string => {
    const filters = activeTagFilters(view);

    if (view.favorite === "yes" && filters.length === 1 && !view.search.trim()) {
        return favoriteTagsHref(kind);
    }

    // Keywords alone are the library's own filter, live and without a limit (§6).
    if (
        isDescribedKind(kind) &&
        filters.length > 0 &&
        filters.every(({ id }) => id === "keywords" || id.startsWith("notKeywords:")) &&
        view.keywords.length > 0 &&
        !view.search.trim()
    ) {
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
    const gridKind = view.videos !== "no" ? "video" : view.photos !== "no" ? "image" : "clip";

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
