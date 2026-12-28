"use client";

import { useCallback, useState } from "react";
import {
    keepPreviousData,
    useInfiniteQuery,
    useMutation,
    useQueries,
    useQuery,
    useQueryClient,
    type InfiniteData,
    type QueryClient,
} from "@tanstack/react-query";

import {
    normalizeName,
    type HonoredTagsResponse,
    type SetTagPictureInput,
    type TagBrowseQuery,
    type TagBrowseResponse,
    type TagChangeResult,
    type TagMovePreview,
    type TagCompanionsResponse,
    type TagNamesResponse,
    type TagPeek,
    type ShownTagPicture,
    type TagPicture,
    type RoomRatings,
    type TagPrintsResponse,
    type TagProfile,
    type TagSelectionChange,
    type TagSelectionItems,
    type TagSelectionResult,
    type TagScope,
    type TagSearchAllResponse,
    type TagSearchResponse,
    type VocabularyResponse,
    type Tag,
    type TagBatch,
    type UpdateTagInput,
    type UserTagMarks,
    type UserTagPatch,
    UntaggedCount,
} from "@private-stock/core";

import type { HeartBurst } from "@/components/FavoriteToggle";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { answersTo, oneOfEachName } from "@/lib/typedNames";

/**
 * Reading and changing the tag vocabulary (§6).
 *
 * One module rather than a `useMutation` in each dialogue, following `playlists.ts` and
 * `savedFilters.ts`: the interesting part of a vocabulary change is not the request but **what
 * it invalidates**, and that is identical for every one of them. Written per-dialogue it would
 * be six copies of a three-key cascade, and the one that drifts is the one where a rename
 * leaves the old name on the chips until a reload.
 */

/**
 * Everything a vocabulary change moves.
 *
 * Four strokes, and none is optional:
 *
 * - `tags.all()` — the suggestion lists, the lists and the batch history.
 * - `media.facets()` — every filter panel's chips and counts, per filter, all of them.
 * - `media.all()` — tags are a membership test as well as a property, so a merge or a delete
 *   changes which page an item belongs on (`docs/CACHE_KEYS.md` §2).
 * - `clips.all()` — clips carry the same tags, and /clips filters on them (§14d).
 *
 * The item detail is reached by `media.all()`'s prefix, which is why it is not listed again.
 */
export const invalidateVocabulary = (queryClient: QueryClient): void => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.tags.all() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.media.facets() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.media.all() });
    // Clips carry the same vocabulary (§14d), so a rename, merge or delete changes their chips
    // and the browser's tag fields too -- and an undone batch may have been a batch of clips.
    void queryClient.invalidateQueries({ queryKey: queryKeys.clips.all() });
};

/**
 * One facet's vocabulary, for the box somebody is typing a name into.
 *
 * `GET /api/tags?kind=` has always answered this — count-ordered, capped, one facet and one
 * system per request — and exactly one box in the app used it. It lives here rather than
 * inside a component so the three that need it share a cache entry instead of three.
 *
 * `enabled` is the caller's: the dialogues open onto a focused box and want it at once, while
 * the detail drawer draws a box per facet and would otherwise fire five requests for
 * autocomplete nobody has asked for, on a NAS, on a page whose real job is playing a video.
 *
 * Your own keywords and the library's together, each saying which it is (§6 "One keyword box").
 */
export const useTagSuggestions = (kind: string, enabled: boolean) =>
    useQuery({
        queryKey: queryKeys.tags.byKind(kind),
        queryFn: () => api<{ tags: Tag[] }>(`/api/tags?kind=${encodeURIComponent(kind)}`),
        enabled,
        /**
         * Fresh for a minute, and revalidated whenever the window comes back, fresh or not.
         *
         * A name coined in this tab arrives through the tag edit's invalidation. One coined in
         * another tab, or by somebody else, has nothing to invalidate here -- and with five
         * minutes of freshness and the app's refetch-on-focus off, the other tab went on offering
         * the old list, so the new name was typed again by hand and the box looked broken. Coming
         * back to the window always asks again, which is that case. Within one tab a minute of
         * freshness saves the read on every box opened: it counts every tag's items in the facet,
         * and opening boxes one after another while tagging asked it each time (2026-11-28).
         */
        staleTime: 60_000,
        refetchOnWindowFocus: "always",
    });

/**
 * One facet's names matching what is typed into a tag box, best match first (§5b "One rule for
 * names"). The server searches the whole vocabulary by its rule and orders the matches; the box
 * shows them as they come. `typed` arrives debounced, and the previous answer stays on screen
 * while the next is asked for, so the list does not blank between keystrokes.
 */
/**
 * How long a tag box waits after the last keystroke before it searches.
 *
 * 150 ms was quicker than people type: on the NAS "M", "Ma", "Mat" and "Math" were four searches
 * queued behind each other (2026-11-28). At 300 ms a name typed at speed is usually one, and a
 * superseded one is cancelled anyway (`useTagSearch`).
 */
export const TAG_SEARCH_DEBOUNCE_MS = 300;

/** Names a tag box is sent, each with its picture read: past this, another letter is quicker. */
export const TAG_SEARCH_LIMIT = 20;

const searchTags = (kind: string, typed: string, signal: AbortSignal) =>
    api<TagSearchResponse>(
        `/api/tags?kind=${encodeURIComponent(kind)}&q=${encodeURIComponent(typed)}&limit=${TAG_SEARCH_LIMIT}`,
        { signal }
    );

export const useTagSearch = (kind: string, typed: string, enabled: boolean) =>
    useQuery({
        queryKey: queryKeys.tags.search(kind, typed),
        // Cancelled when the next keystroke replaces it, so the server can give up its turn for a
        // reader rather than search for a prefix nobody is looking at (`runOffThread`).
        queryFn: ({ signal }) => searchTags(kind, typed, signal),
        enabled: enabled && typed !== "",
        placeholderData: keepPreviousData,
        // A name coined in another tab or by somebody else has nothing to invalidate here.
        staleTime: 0,
    });

/**
 * Which of some typed keywords are the library's, so that a bulk apply can say it is for everyone
 * before it is pressed (§6 "One keyword box"). The box's own searches, answered from its cache.
 */
export const useSharedKeywords = (names: string[], enabled: boolean): string[] =>
    useQueries({
        queries: names.map((name) => ({
            queryKey: queryKeys.tags.search("tag", name),
            queryFn: ({ signal }: { signal: AbortSignal }) => searchTags("tag", name, signal),
            enabled,
            staleTime: 60_000,
        })),
        combine: (answers) =>
            names.filter((name, index) => {
                const found = answers[index]?.data;
                const tag =
                    found && !found.near
                        ? oneOfEachName(found.tags).find((each) =>
                              answersTo(each, normalizeName(name))
                          )
                        : undefined;

                return tag?.private === false;
            }),
    });

/**
 * What was typed, searched in every tag box at once, for the any-tag box (§14 "Hotkeys", `e`).
 * Debounced and cancelled as one box's search is (`useTagSearch`).
 */
export const useTagSearchAll = (typed: string, enabled: boolean) =>
    useQuery({
        queryKey: queryKeys.tags.searchAll(typed),
        queryFn: ({ signal }) =>
            api<TagSearchAllResponse>(`/api/tags/search?q=${encodeURIComponent(typed)}`, {
                signal,
            }),
        enabled: enabled && typed !== "",
        placeholderData: keepPreviousData,
        staleTime: 0,
    });

export interface VocabularyFilters {
    /** One system alone, the library's or yours; both when left out (§6). */
    scope?: TagScope;
    kind: string;
    search?: string;
    page: number;
    pageSize: number;
}

const vocabularyParams = (filters: VocabularyFilters): URLSearchParams => {
    const params = new URLSearchParams({
        limit: String(filters.pageSize),
        offset: String(filters.page * filters.pageSize),
    });

    params.set("kind", filters.kind);
    if (filters.scope) params.set("scope", filters.scope);
    if (filters.search) params.set("search", filters.search);

    return params;
};

/**
 * `enabled` is for the merge dialogue, which lives on every row of a list: it wants targets
 * only once somebody opens it, not a request per row on the way in.
 */
export const useVocabulary = (filters: VocabularyFilters, enabled = true) => {
    const params = vocabularyParams(filters);

    return useQuery({
        queryKey: queryKeys.tags.list(params.toString()),
        queryFn: () => api<VocabularyResponse>(`/api/tags/vocabulary?${params.toString()}`),
        enabled,
        // Paging a long vocabulary should not flash an empty table between pages, the same
        // reason the grid and playlist items keep the previous page.
        placeholderData: (previous) => previous,
    });
};

/** What some tags are called, by id, for a Tags page's keyword chips (§6). */
export const useKeywordNames = (tagIds: string[]): ((id: string) => string | undefined) => {
    const ids = [...new Set(tagIds)].sort().join(",");
    const { data } = useQuery({
        queryKey: queryKeys.tags.names(ids),
        queryFn: () => api<TagNamesResponse>(`/api/tags/names?ids=${ids}`),
        enabled: ids !== "",
        staleTime: 5 * 60_000,
        placeholderData: keepPreviousData,
    });

    return (id) => data?.referencedTags[id]?.name;
};

/** What a browse list asks: the route's query, but for the page. */
export type TagBrowseFilters = Omit<TagBrowseQuery, "page">;

/**
 * A browse page, loaded a page of rows at a time as it scrolls (§6 "Tags").
 *
 * Infinite rather than paged: this is a wall of people to scroll past, not a table to jump
 * around in, and page numbers under a list of faces are a question nobody is asking.
 */
/** A browse's filters as the address carries them. */
const filterParams = (filters: TagBrowseFilters): URLSearchParams => {
    const params = new URLSearchParams({ kind: filters.kind });

    if (filters.scope) params.set("scope", filters.scope);
    if (filters.search) params.set("search", filters.search);
    if (filters.favorite) params.set("favorite", filters.favorite);
    if (filters.honored) params.set("honored", filters.honored);
    if (filters.picture) params.set("picture", filters.picture);
    if (filters.sharpness?.length) params.set("sharpness", filters.sharpness.join(","));
    if (filters.photos) params.set("photos", filters.photos);
    if (filters.clips) params.set("clips", filters.clips);
    if (filters.unused) params.set("unused", "1");
    if (filters.duplicates) params.set("duplicates", "1");
    if (filters.named) params.set("named", filters.named);
    if (filters.links) params.set("links", filters.links);
    if (filters.size?.length) params.set("size", filters.size.join(","));
    if (filters.rating?.length) params.set("rating", filters.rating.join(","));
    if (filters.keywords?.length) {
        params.set("keywords", filters.keywords.join(","));
        params.set("keywordMatch", filters.keywordMatch ?? "all");
    }
    if (filters.notKeywords?.length) params.set("notKeywords", filters.notKeywords.join(","));
    if (filters.keywords?.length || filters.notKeywords?.length) {
        if (filters.keywordsOn) params.set("keywordsOn", filters.keywordsOn);
        if (filters.keywordAmount) params.set("keywordAmount", filters.keywordAmount);
    }

    return params;
};

export const useTagBrowse = (filters: TagBrowseFilters, enabled = true) => {
    const params = filterParams(filters);

    params.set("sort", filters.sort);
    params.set("seed", String(filters.seed));
    if (filters.direction) params.set("direction", filters.direction);
    if (filters.rowKeywords) params.set("rowKeywords", "1");

    return useInfiniteQuery({
        enabled,
        queryKey: queryKeys.tags.browse(filters.kind, params.toString()),
        queryFn: ({ pageParam }) =>
            api<TagBrowseResponse>(`/api/tags/browse?${params.toString()}&page=${pageParam}`),
        initialPageParam: 0,
        getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
        // A new search should not blank the list while it loads, the vocabulary table's reason.
        placeholderData: (previous) => previous,
    });
};

export const useTagProfile = (tagId: string, seed: number) =>
    useQuery({
        queryKey: queryKeys.tags.profile(tagId, seed),
        queryFn: () => api<TagProfile>(`/api/tags/${encodeURIComponent(tagId)}?seed=${seed}`),
    });

/**
 * The card over a tag's name (§6 "A tag's peek card"), asked for when a pointer settles on the
 * name rather than when the name is drawn: a list of fifty names costs nothing until one is
 * hovered. Fresh for five minutes, so passing back over a name does not ask again; a rating,
 * a favourite or any tagging reaches it sooner (`docs/CACHE_KEYS.md`).
 */
export const useTagPeek = (tagId: string, seed: number, enabled: boolean) =>
    useQuery({
        queryKey: queryKeys.tags.peek(tagId, seed),
        queryFn: () => api<TagPeek>(`/api/tags/${encodeURIComponent(tagId)}/peek?seed=${seed}`),
        enabled,
        staleTime: 5 * 60_000,
    });

/**
 * "Appears with" on a tag's page, asked for on its own (§6 "Tags", §20).
 *
 * `enabled` is the page's: true once the profile has drawn, the tag is a library performer and
 * the section is near the viewport. It used to be part of the profile, and every visit waited
 * on it -- with the web process stopped for everyone else while it was read.
 *
 * Fresh for ten minutes rather than the app's half-minute: who appears with whom moves only
 * when somebody tags, renames, merges or deletes, and each of those reaches this key through
 * `tags.all()`; a trash, restore or purge reaches it through `invalidateListable`. Coming back
 * to a performer within a visit should not ask again.
 */
export const useTagCompanions = (tagId: string, seed: number, enabled: boolean) =>
    useQuery({
        queryKey: queryKeys.tags.companions(tagId, seed),
        queryFn: () =>
            api<TagCompanionsResponse>(
                `/api/tags/${encodeURIComponent(tagId)}/companions?seed=${seed}`
            ),
        enabled,
        staleTime: 10 * 60_000,
    });

/**
 * The three prints at the top of a tag's page (§6 "A tag's prints"). Held for ten minutes, as the
 * companions are: a heart given while looking should not change the pictures under somebody.
 */
export const useTagPrints = (tagId: string, seed: number) =>
    useQuery({
        queryKey: queryKeys.tags.prints(tagId, seed),
        queryFn: () =>
            api<TagPrintsResponse>(`/api/tags/${encodeURIComponent(tagId)}/prints?seed=${seed}`),
        staleTime: 10 * 60_000,
    });

/**
 * The viewer's ratings of the whole room, behind any tag's (§6 "A tag's ratings"). One answer for
 * every tag, asked for when a histogram is first drawn; a rating marks it stale.
 */
export const useRoomRatings = (enabled = true) =>
    useQuery({
        queryKey: queryKeys.tags.roomRatings(),
        queryFn: () => api<RoomRatings>("/api/tags/ratings"),
        enabled,
        staleTime: 10 * 60_000,
    });

const NO_HONORS: ReadonlyMap<string, string> = new Map();

/** Outside the component, so the map is built once per answer rather than on every render. */
const honoredById = ({ tags }: HonoredTagsResponse): ReadonlyMap<string, string> =>
    new Map(tags.map(({ tagId, kind }) => [tagId, kind]));

/**
 * The tags this viewer has honored in this room, by id, with each one's kind (§6 "Honors").
 *
 * One small list every heart looks itself up in, rather than a field on every answer that names a
 * tag: rows, cards, a page, five Insights lists and two charts would each have to carry it.
 */
export const useHonoredTags = (): ReadonlyMap<string, string> =>
    useQuery({
        queryKey: queryKeys.tags.honored(),
        queryFn: () => api<HonoredTagsResponse>("/api/tags/honored"),
        staleTime: 5 * 60_000,
        select: honoredById,
    }).data ?? NO_HONORS;

/**
 * This viewer's marks on one tag: the heart, and the honors above it (§6 "Favourite tags",
 * "Honors").
 *
 * Not a vocabulary change, so not `invalidateVocabulary`: nothing about the tag itself moved.
 * What moves is everything that reads the mark: the browse lists (a "Favourites only" list
 * gains or loses the row), the tag's own page, the library panel's Favourites ♥ counts, and
 * any grid filtered by "my favourite performers" -- that filter is resolved live (§14e), so a
 * new favourite is a new member of it. The honored list is written and refetched too.
 *
 * The answer is written into them all before they refetch, for `useUserMedia`'s reason: a heart
 * showing the sent value only while the request is in flight un-presses itself for a round
 * trip between the response and the refetch.
 *
 * Returns what a heart needs rather than the mutation: the marks to show (those in flight, else
 * the stored ones), the change, and the burst for a new one.
 */
export const useTagMarks = (tagId: string, stored: boolean) => {
    const queryClient = useQueryClient();
    const [burst, setBurst] = useState<HeartBurst | null>(null);
    const storedHonored = useHonoredTags().has(tagId);

    const { mutate, isPending, variables } = useMutation({
        mutationFn: (patch: UserTagPatch) =>
            api<UserTagMarks>(`/api/tags/${encodeURIComponent(tagId)}/user`, {
                method: "PATCH",
                body: JSON.stringify(patch),
            }),
        onSuccess: ({ favorite, honored }) => {
            queryClient.setQueriesData<TagProfile>(
                { queryKey: queryKeys.tags.profileOf(tagId) },
                (current) => (current ? { ...current, favorite } : current)
            );
            queryClient.setQueriesData<TagPeek>(
                { queryKey: queryKeys.tags.peekOf(tagId) },
                (current) => (current ? { ...current, favorite } : current)
            );
            queryClient.setQueriesData<InfiniteData<TagBrowseResponse>>(
                { queryKey: queryKeys.tags.browseAll() },
                (current) =>
                    current && {
                        ...current,
                        pages: current.pages.map((page) => ({
                            ...page,
                            rows: page.rows.map((row) =>
                                row.tag.id === tagId ? { ...row, favorite } : row
                            ),
                        })),
                    }
            );

            if (!honored) {
                queryClient.setQueryData<HonoredTagsResponse>(
                    queryKeys.tags.honored(),
                    (current) =>
                        current && { tags: current.tags.filter((tag) => tag.tagId !== tagId) }
                );
            }

            void queryClient.invalidateQueries({ queryKey: queryKeys.tags.browseAll() });
            void queryClient.invalidateQueries({ queryKey: queryKeys.media.facets() });
            void queryClient.invalidateQueries({ queryKey: queryKeys.media.all() });
            // Insights reads every entry's heart again on each read (§14i).
            void queryClient.invalidateQueries({ queryKey: queryKeys.insights() });

            // Waited for, so the crown is shown from the request until the list that keeps it has
            // it: the answer names no kind, and a row written without one would be half a row.
            return queryClient.invalidateQueries({ queryKey: queryKeys.tags.honored() });
        },
    });

    const sent = isPending ? variables : undefined;
    // Either mark can carry the other: honors bring the heart, and go with it.
    const favorite = sent?.favorite ?? (sent?.honored ? true : stored);
    const honored = sent?.honored ?? (sent?.favorite === false ? false : storedHonored);

    const mark = useCallback(
        (patch: UserTagPatch) => {
            if (patch.honored) setBurst({ key: Date.now(), glyph: "honors" });
            else if (patch.favorite) setBurst({ key: Date.now(), glyph: "heart" });

            mutate(patch);
        },
        [mutate]
    );

    return { favorite, honored, mark, burst };
};

/**
 * Choosing a tag's picture, or taking the choice back (§6 "A tag's picture").
 *
 * The picture is drawn wherever the tag is: its browse row and tile, its page, the companions
 * rows, the tag boxes' suggestions, Review › Faces and every item carrying it. So `tags.all()` and
 * `media.all()` -- the item detail is under that prefix -- and nothing narrower; a picture is
 * chosen rarely, and a stale one on any of those reads as the choice not having worked.
 */
const useTagPictureMutation = <V>(
    request: (variables: V) => Promise<{ picture: ShownTagPicture | null }>,
    onDone?: (picture: ShownTagPicture | null) => void
) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: request,
        onSuccess: ({ picture }) => {
            void queryClient.invalidateQueries({ queryKey: queryKeys.tags.all() });
            void queryClient.invalidateQueries({ queryKey: queryKeys.media.all() });
            onDone?.(picture);
        },
    });
};

export const useSetTagPicture = (
    tagId: string,
    onDone?: (picture: ShownTagPicture | null) => void
) =>
    useTagPictureMutation(
        (input: SetTagPictureInput) =>
            api<{ picture: TagPicture }>(`/api/tags/${encodeURIComponent(tagId)}/picture`, {
                method: "PUT",
                body: JSON.stringify(input),
            }),
        onDone
    );

/** Keep the automatic picture as though somebody had chosen it, so no job redraws it. */
export const useKeepTagPicture = (
    tagId: string,
    onDone?: (picture: ShownTagPicture | null) => void
) =>
    useTagPictureMutation(
        () =>
            api<{ picture: TagPicture }>(`/api/tags/${encodeURIComponent(tagId)}/picture/keep`, {
                method: "POST",
            }),
        onDone
    );

export const useClearTagPicture = (
    tagId: string,
    onDone?: (picture: ShownTagPicture | null) => void
) =>
    useTagPictureMutation(
        () =>
            api<{ picture: ShownTagPicture | null }>(
                `/api/tags/${encodeURIComponent(tagId)}/picture`,
                {
                    method: "DELETE",
                }
            ),
        onDone
    );

/**
 * One mutation shape for every vocabulary change.
 *
 * `onDone` rather than a return value, because each dialogue closes itself and reports its own
 * sentence — "412 items" reads differently after a merge than after a delete.
 */
const useVocabularyMutation = <TVariables, TResult>(
    request: (variables: TVariables) => Promise<TResult>,
    onDone?: (result: TResult) => void
) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: request,
        onSuccess: (result) => {
            invalidateVocabulary(queryClient);
            onDone?.(result);
        },
    });
};

/** An edit as the route validates it, plus the tag it is for. */
type TagEdit = UpdateTagInput & { id: string };

export const useUpdateTag = (onDone?: (tag: Tag) => void) =>
    useVocabularyMutation(
        ({ id, ...changes }: TagEdit) =>
            api<Tag>(`/api/tags/${id}`, { method: "PATCH", body: JSON.stringify(changes) }),
        onDone
    );

export const useDeleteTag = (onDone?: (result: TagChangeResult) => void) =>
    useVocabularyMutation(
        (id: string) => api<TagChangeResult>(`/api/tags/${id}`, { method: "DELETE" }),
        onDone
    );

export const useMergeTags = (onDone?: (result: TagChangeResult) => void) =>
    useVocabularyMutation(
        ({ id, intoTagId, keepAlias }: { id: string; intoTagId: string; keepAlias: boolean }) =>
            api<TagChangeResult>(`/api/tags/${id}/merge`, {
                method: "POST",
                body: JSON.stringify({ intoTagId, keepAlias }),
            }),
        onDone
    );

/**
 * Publishing and unpublishing, which also move what other people's searches find.
 *
 * Public tags are in the search document and private ones are not, so this is the one
 * vocabulary change whose effect reaches accounts that were not looking at it (§5c). The
 * reindex is the server's; the cascade here is the same as every other change.
 */
export const useSetTagScope = (onDone?: (result: TagChangeResult) => void) =>
    useVocabularyMutation(
        ({ id, scope }: { id: string; scope: TagScope }) =>
            api<TagChangeResult>(`/api/tags/${id}/scope`, {
                method: "PUT",
                body: JSON.stringify({ scope }),
            }),
        onDone
    );

/**
 * What publishing a tag, or making it private, would do (§6). Asked again each time the dialogue
 * opens: whether anybody else has used it can change without anything here hearing of it.
 */
export const useTagMovePreview = (id: string, scope: TagScope, enabled: boolean) =>
    useQuery({
        queryKey: queryKeys.tags.movePreview(id, scope),
        queryFn: () => api<TagMovePreview>(`/api/tags/${id}/scope`),
        enabled,
        staleTime: 0,
    });

/** How many items carry any of the ticked tags: what a bulk change's confirmation says (§6). */
export const useTagSelectionItems = (tagIds: string[], enabled: boolean) => {
    const ids = [...tagIds].sort().join(",");

    return useQuery({
        queryKey: queryKeys.tags.selectionItems(ids),
        queryFn: () => api<TagSelectionItems>(`/api/tags/selection?ids=${ids}`),
        enabled: enabled && ids !== "",
    });
};

/** Publishes or deletes the ticked tags, all or none (§6 "Tidying the vocabulary"). */
export const useChangeTagSelection = (onDone?: (result: TagSelectionResult) => void) =>
    useVocabularyMutation(
        (change: TagSelectionChange) =>
            api<TagSelectionResult>("/api/tags/selection", {
                method: "POST",
                body: JSON.stringify(change),
            }),
        onDone
    );

export const useTagBatches = () =>
    useQuery({
        queryKey: queryKeys.tags.batches(),
        queryFn: () => api<{ batches: TagBatch[] }>("/api/tags/bulk/batches"),
    });

/**
 * Withdraw a batch. An OCR accept is one, and undoing it also puts back the readings it corrected
 * (§5d), so the OCR lists are owed a look too. See docs/CACHE_KEYS.md.
 */
export const useUndoBatch = (onDone?: (result: { removed: number }) => void) => {
    const queryClient = useQueryClient();

    return useVocabularyMutation(
        (id: string) =>
            api<{ removed: number }>(`/api/tags/bulk/batches/${id}`, { method: "DELETE" }),
        (result) => {
            void queryClient.invalidateQueries({ queryKey: queryKeys.ocr.all() });
            onDone?.(result);
        }
    );
};

/**
 * "Not them", from "Find untagged" (§5d): the items leave the filter and the performer's
 * "Likely", and the filter's counts move. See docs/CACHE_KEYS.md.
 */
export const useRefuseMentions = (tagId: string | null) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (mediaIds: string[]) =>
            api<{ refused: number }>(`/api/tags/${encodeURIComponent(tagId ?? "")}/mentions`, {
                method: "POST",
                body: JSON.stringify({ mediaIds }),
            }),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: queryKeys.media.all() });
            void queryClient.invalidateQueries({ queryKey: queryKeys.media.facets() });
            void queryClient.invalidateQueries({
                queryKey: queryKeys.tags.untaggedCount(tagId ?? ""),
            });
        },
    });
};

/** How often to ask again while the names are being matched: a run takes tens of seconds. */
const MATCHING_POLL_MS = 3_000;

/**
 * Whether the names are still being matched against the library (§5d "Still matching"), for a
 * Find untagged grid: asked again every few seconds while they are, and when the run lands the
 * grid's pages and counts are refreshed, so the list fills in without anybody reloading.
 *
 * The refresh is in the query function rather than an effect: it is the moment the answer turns
 * from yes to no, which only the fetch that sees both sides knows.
 */
export const useMentionsMatching = (tagId: string | null) => {
    const queryClient = useQueryClient();

    return useQuery({
        queryKey: queryKeys.tags.matching(tagId ?? ""),
        queryFn: async () => {
            const before = queryClient.getQueryData<{ matching: boolean }>(
                queryKeys.tags.matching(tagId ?? "")
            );
            const now = await api<{ matching: boolean }>(
                `/api/tags/${encodeURIComponent(tagId ?? "")}/mentions`
            );

            if (before?.matching && !now.matching) {
                void queryClient.invalidateQueries({ queryKey: queryKeys.media.all() });
                void queryClient.invalidateQueries({ queryKey: queryKeys.media.facets() });
            }

            return now;
        },
        enabled: tagId !== null,
        refetchInterval: (query) => (query.state.data?.matching ? MATCHING_POLL_MS : false),
    });
};

/**
 * How many items name this tag without carrying it (§5d "Find untagged"), asked again while the
 * names are still being matched: a performer just named is counted when the match lands.
 */
export const useUntaggedCount = (tagId: string) =>
    useQuery({
        queryKey: queryKeys.tags.untaggedCount(tagId),
        queryFn: () =>
            api<UntaggedCount>(`/api/tags/${encodeURIComponent(tagId)}/mentions?count=1`),
        refetchInterval: (query) => (query.state.data?.matching ? MATCHING_POLL_MS : false),
    });
