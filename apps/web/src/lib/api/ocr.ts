import {
    useInfiniteQuery,
    useMutation,
    useQuery,
    useQueryClient,
    type InfiniteData,
    type QueryClient,
    type QueryKey,
} from "@tanstack/react-query";

import type {
    DesktopKey,
    DesktopStatus,
    OcrChangeResult,
    OcrCorrectionTarget,
    OcrCounts,
    OcrEditInput,
    OcrMatchDecideInput,
    OcrMatchItemPage,
    OcrMatchManualInput,
    OcrMatchPage,
    OcrMatchResult,
    OcrMatchStatus,
    OcrQueueAcceptInput,
    OcrQueuePage,
    OcrQueueSkipInput,
    OcrReadOn,
    OcrTrustReadingsInput,
    OcrRechecks,
    OcrReviewInput,
    OcrRuleTagPage,
    OcrRuleTagUndoInput,
    OcrStringDismissInput,
    OcrStringEditInput,
    OcrStringUntagInput,
    ReviewMedia,
} from "@private-stock/core";
import { reviewMediaKind } from "@private-stock/core";

import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { invalidateVocabulary } from "@/lib/api/tags";

/**
 * OCR: the queue of items whose text names a performer or source, the log of what rules tagged,
 * the Rules list, and correcting text from an item's details (§5d).
 *
 * Every list here loads a page at a time from a cursor and keeps going as the reader scrolls.
 * Nothing refetches every loaded page after an action: the rows acted on are patched where they
 * sit, and the rest of the OCR caches are only marked stale for when they are next shown.
 */

const query = (params: Record<string, string | undefined>): string => {
    const search = new URLSearchParams();

    for (const [key, value] of Object.entries(params)) {
        if (value) search.set(key, value);
    }

    return search.toString();
};

const withCursor = (params: string, after: string | null): string =>
    after ? `${params}${params ? "&" : ""}after=${encodeURIComponent(after)}` : params;

export const useOcrCounts = (enabled = true) =>
    useQuery({
        enabled,
        queryKey: queryKeys.ocr.counts(),
        queryFn: () => api<OcrCounts>("/api/ocr/counts"),
    });

/**
 * Change the rows of a loaded infinite list in place.
 *
 * `edit` returns the row as it should now read, or null to take it off the list. The cursors
 * stay valid: they point at sort values, not positions, so a page that lost rows still
 * continues from where it did.
 */
export const patchInfinite = <Page, Row>(
    queryClient: QueryClient,
    key: QueryKey,
    rowsOf: (page: Page) => Row[],
    withRows: (page: Page, rows: Row[]) => Page,
    edit: (row: Row) => Row | null
): void => {
    queryClient.setQueryData<InfiniteData<Page>>(key, (data) =>
        data
            ? {
                  ...data,
                  pages: data.pages.map((page) =>
                      withRows(
                          page,
                          rowsOf(page).flatMap((row) => {
                              const next = edit(row);
                              return next === null ? [] : [next];
                          })
                      )
                  ),
              }
            : data
    );
};

/**
 * After any OCR action (§5d).
 *
 * The counts refetch, because they are cheap and on screen. The other OCR lists are marked
 * stale without being refetched — `refetchType: "none"` — so a list somebody switches to loads
 * fresh, while the one they are working through is left as the caller patched it rather than
 * reloaded page by page. Each item whose text or tags changed has its details refreshed, so a
 * player open on it shows the change.
 */
const afterChange = (queryClient: QueryClient, mediaIds: string[]): void => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.ocr.all(), refetchType: "none" });
    void queryClient.invalidateQueries({ queryKey: queryKeys.ocr.counts() });

    for (const mediaId of mediaIds) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.media.detail(mediaId) });
    }
};

export const useOcrReview = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (input: OcrReviewInput) =>
            api<OcrChangeResult>("/api/ocr/review", {
                method: "POST",
                body: JSON.stringify(input),
            }),
        onSuccess: (result) => afterChange(queryClient, result.mediaIds),
    });
};

export const useOcrEdit = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (input: OcrEditInput) =>
            api<OcrChangeResult>("/api/ocr/edit", {
                method: "POST",
                body: JSON.stringify(input),
            }),
        onSuccess: (result) => afterChange(queryClient, result.mediaIds),
    });
};

/**
 * Items whose text names somebody nobody has decided about, newest first (§5d), of videos,
 * photos or both.
 */
export const useOcrQueue = (media: ReviewMedia) =>
    useInfiniteQuery({
        queryKey: queryKeys.ocr.queueOf(media),
        queryFn: ({ pageParam }) =>
            api<OcrQueuePage>(
                `/api/ocr/queue?${withCursor(query({ media: reviewMediaKind(media) }), pageParam)}`
            ),
        initialPageParam: null as string | null,
        getNextPageParam: (last) => last.next,
    });

/** What rules tagged by themselves, newest first: the log they are checked against (§5d). */
export const useOcrRuleTags = (enabled = true) =>
    useInfiniteQuery({
        enabled,
        queryKey: queryKeys.ocr.ruleTags(),
        queryFn: ({ pageParam }) =>
            api<OcrRuleTagPage>(`/api/ocr/rules/tags?${withCursor("", pageParam)}`),
        initialPageParam: null as string | null,
        getNextPageParam: (last) => last.next,
    });

export interface OcrMatchFilters {
    status: OcrMatchStatus;
    search: string;
}

export const ocrMatchesKey = (filters: OcrMatchFilters): QueryKey =>
    queryKeys.ocr.matches(query({ ...filters }));

/** Strings with a decided pair: the Rules list (§5d). */
export const useOcrMatches = (filters: OcrMatchFilters) => {
    const params = query({ ...filters });

    return useInfiniteQuery({
        queryKey: queryKeys.ocr.matches(params),
        queryFn: ({ pageParam }) =>
            api<OcrMatchPage>(`/api/ocr/matches?${withCursor(params, pageParam)}`),
        initialPageParam: null as string | null,
        getNextPageParam: (last) => last.next,
        placeholderData: (previous) => previous,
    });
};

export const useOcrMatchItems = (textNorm: string, enabled = true) => {
    const params = query({ textNorm });

    return useInfiniteQuery({
        queryKey: queryKeys.ocr.matchItems(textNorm, params),
        queryFn: ({ pageParam }) =>
            api<OcrMatchItemPage>(`/api/ocr/matches/items?${withCursor(params, pageParam)}`),
        initialPageParam: null as string | null,
        getNextPageParam: (last) => last.next,
        enabled,
    });
};

/**
 * After a match decision: what any OCR action reaches, and — for one that tagged or untagged
 * items — everything a bulk tag reaches, because that is what it was.
 */
const useMatchMutation = <Input, Result extends { mediaIds: string[] } = OcrMatchResult>(
    path: string,
    tags: boolean
) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (input: Input) =>
            api<Result>(`/api/ocr/${path}`, {
                method: "POST",
                body: JSON.stringify(input),
            }),
        onSuccess: (result) => {
            afterChange(queryClient, result.mediaIds);

            if (tags) {
                invalidateVocabulary(queryClient);
            }
        },
    });
};

export const useAcceptOnItem = () => useMatchMutation<OcrQueueAcceptInput>("queue/accept", true);
export const useSkipOnItem = () => useMatchMutation<OcrQueueSkipInput>("queue/skip", false);
export const useRejectOcrMatch = () =>
    useMatchMutation<OcrMatchDecideInput>("matches/reject", false);
export const useUndoOcrMatch = () => useMatchMutation<OcrMatchDecideInput>("matches/undo", true);
export const useManualOcrMatch = () =>
    useMatchMutation<OcrMatchManualInput>("matches/manual", true);
export const useUndoRuleTag = () =>
    useMatchMutation<OcrRuleTagUndoInput, OcrChangeResult>("rules/tags/undo", true);

/**
 * Every string read on screen that names one performer or source, with its corrections: the tag's
 * "Read on screen" (§5d "Putting a mistake right"). One list, not pages: tens of strings.
 */
export const useOcrReadOn = (tagId: string) =>
    useQuery({
        queryKey: queryKeys.ocr.readOn(tagId),
        queryFn: () => api<OcrReadOn>(`/api/tags/${encodeURIComponent(tagId)}/screen`),
    });

/**
 * Trust a source's name on screen, misreadings too, or stop (§5d "A trusted source"). The worker
 * accepts its waiting pairs a moment later, so To tag, its counts and Tagged for you are marked
 * stale as well as this tag's switch. See docs/CACHE_KEYS.md.
 */
export const useTrustReadings = (tagId: string) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (input: OcrTrustReadingsInput) =>
            api<{ ok: true }>(`/api/tags/${encodeURIComponent(tagId)}/screen/trust`, {
                method: "PUT",
                body: JSON.stringify(input),
            }),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: queryKeys.ocr.readOn(tagId) });
            void queryClient.invalidateQueries({ queryKey: queryKeys.ocr.queue() });
            void queryClient.invalidateQueries({ queryKey: queryKeys.ocr.counts() });
            void queryClient.invalidateQueries({ queryKey: queryKeys.ocr.ruleTags() });
        },
    });
};

/** Accept corrections whose reading as it was names somebody now: "Read right after all?". */
export const useOcrRechecks = (enabled = true) =>
    useQuery({
        enabled,
        queryKey: queryKeys.ocr.rechecks(),
        queryFn: () => api<OcrRechecks>("/api/ocr/rechecks"),
    });

/**
 * After a change made from a tag's "Read on screen" or the rechecks: what any OCR action reaches,
 * and those two lists refetched, since they are what is on screen and short. See
 * docs/CACHE_KEYS.md.
 */
export const refreshCorrections = (queryClient: QueryClient, mediaIds: string[]): void => {
    afterChange(queryClient, mediaIds);
    void queryClient.invalidateQueries({ queryKey: queryKeys.ocr.readOnAll() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.ocr.rechecks() });
};

const useCorrectionMutation = <Input>(path: string, tags: boolean) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (input: Input) =>
            api<OcrChangeResult>(`/api/ocr/strings/${path}`, {
                method: "POST",
                body: JSON.stringify(input),
            }),
        onSuccess: (result) => {
            refreshCorrections(queryClient, result.mediaIds);

            if (tags) {
                invalidateVocabulary(queryClient);
            }
        },
    });
};

export const useEditOcrString = () => useCorrectionMutation<OcrStringEditInput>("edit", false);
export const useRestoreOcrCorrection = () =>
    useCorrectionMutation<OcrCorrectionTarget>("restore", false);
export const useKeepOcrCorrection = () => useCorrectionMutation<OcrCorrectionTarget>("keep", false);
export const useDismissOcrString = () =>
    useCorrectionMutation<OcrStringDismissInput>("dismiss", false);
export const useUntagOcrString = () => useCorrectionMutation<OcrStringUntagInput>("untag", true);

/** Whether the desktop helper has a key, and what it last did (§5d "A second reading on the desktop"). */
export const useDesktopStatus = () =>
    useQuery({
        queryKey: queryKeys.ocr.desktop(),
        queryFn: () => api<DesktopStatus>("/api/admin/desktop"),
    });

/** A new helper key, shown once by the caller; the last key stops working. */
export const useMakeDesktopKey = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: () => api<DesktopKey>("/api/admin/desktop/key", { method: "POST" }),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.ocr.desktop() }),
    });
};
