"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { ClipDetail, ClipTag, MediaDetail, MediaTag } from "@private-stock/core";

import { api, ApiError } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";

/**
 * One facet's tags on one item, edited a chip at a time (§5b).
 *
 * The box used to submit the whole facet with `mode: "replace"`, built from the item as the
 * server last described it. That list is stale for the length of a round trip, so a second chip
 * added before the first save came back was sent without the first -- and replaced it away. On
 * a NAS under a scanning worker that round trip is seconds, which is long enough to type
 * another name. Three things change here, and each answers part of that:
 *
 * - **One add or remove per request.** Neither depends on what the client believes the rest of
 *   the facet is, so nothing can be erased by being left out of a list.
 * - **Queued, in order.** The mutations share a `scope`, which TanStack runs one after another,
 *   so a remove can never overtake the add it is undoing.
 * - **Shown at once.** The edit is drawn the moment it is made and folded into the item when the
 *   server answers, so the chip does not vanish for the round trip and reappear.
 *
 * And **a busy database is retried rather than reported**. A 503 means the worker held the write
 * lock past the web's budget (§20); nothing failed, and an add or a remove is safe to repeat.
 * That was the red "Could not save" which worked when tried again by hand.
 */

type EditOp = "add" | "remove";

interface PendingEdit {
    id: number;
    op: EditOp;
    name: string;
    /** The tag a removal is of: a name may be two, yours and the library's (§6). */
    tagId?: string;
    /** A removal that is also "not them" (§5f "Corrections stick"); the server's default. */
    notThem?: boolean;
}

/** Contention and a dropped connection are worth another go; anything else is an answer. */
const isTransient = (error: unknown): boolean =>
    !(error instanceof ApiError) || error.status === 503;

const sameName = (a: string, b: string): boolean =>
    a.trim().toLowerCase() === b.trim().toLowerCase();

/** One chip as drawn: a saved tag, or a name whose add has not come back yet. */
export interface ItemTagChip {
    name: string;
    /** Absent until the server has the tag, which is what makes a chip a link. */
    tagId?: string;
    source?: MediaTag["source"];
    pending: boolean;
    /** Yours alone; undefined while it is being saved, since the server decides (§6). */
    private?: boolean;
    /** Its name is only a label, not one to look up (§6 "Mystery performers"). */
    unnamed?: boolean;
}

/** What a chip needs from a saved tag, on an item or on a clip. */
type SavedTag = Pick<MediaTag, "name" | "tagId" | "private"> & {
    source?: MediaTag["source"];
    unnamed?: boolean;
};

/** The saved tags with the edits still in flight applied over them, in the order they were made. */
const applyEdits = (saved: SavedTag[], edits: PendingEdit[]): ItemTagChip[] =>
    edits.reduce<ItemTagChip[]>(
        (chips, edit) =>
            edit.op === "add"
                ? chips.some((chip) => sameName(chip.name, edit.name))
                    ? chips
                    : [...chips, { name: edit.name.trim(), pending: true }]
                : chips.filter((chip) =>
                      edit.tagId ? chip.tagId !== edit.tagId : !sameName(chip.name, edit.name)
                  ),
        saved.map((tag) => ({
            name: tag.name,
            tagId: tag.tagId,
            source: tag.source,
            private: tag.private,
            unnamed: tag.unnamed,
            pending: false,
        }))
    );

interface QueuedFacetOptions<T extends SavedTag> {
    /** One queue per box, so a remove can never overtake the add it is undoing. */
    queue: string;
    url: string;
    kind: string;
    saved: T[];
    /** Writes the stored list into whatever cache holds it, and invalidates what it moves. */
    onSaved: (tags: T[], op: EditOp) => void;
}

/**
 * The queued, one-chip-at-a-time edit described above, for whatever the tags are on.
 *
 * An item and a clip share it (§14d "Tagging clips"): the race it closes does not care what the
 * tags are attached to.
 */
const useQueuedFacetTags = <T extends SavedTag>({
    queue,
    url,
    kind,
    saved,
    onSaved,
}: QueuedFacetOptions<T>) => {
    const nextId = useRef(0);
    const [pending, setPending] = useState<PendingEdit[]>([]);
    const [error, setError] = useState<string | null>(null);

    const settle = (edit: PendingEdit) =>
        setPending((current) => current.filter((entry) => entry.id !== edit.id));

    const mutation = useMutation({
        scope: { id: queue },
        mutationFn: (edit: PendingEdit) =>
            api<{ tags: T[] }>(url, {
                method: "PUT",
                body: JSON.stringify({
                    kind,
                    ...(edit.tagId ? { tagIds: [edit.tagId] } : { names: [edit.name] }),
                    mode: edit.op,
                    notThem: edit.notThem,
                }),
            }),
        retry: (failureCount, cause) => failureCount < 3 && isTransient(cause),
        retryDelay: (attempt) => 1_000 * (attempt + 1),
        onSuccess: ({ tags }, edit) => {
            onSaved(tags, edit.op);
            settle(edit);
        },
        onError: (cause, edit) => {
            settle(edit);
            setError(
                `Could not ${edit.op === "add" ? "add" : "remove"} "${edit.name}": ${
                    cause instanceof ApiError ? cause.displayMessage : "the server did not answer"
                }`
            );
        },
    });

    const chips = useMemo(() => applyEdits(saved, pending), [saved, pending]);

    const send = useCallback(
        (op: EditOp, name: string, tagId?: string, notThem?: boolean) => {
            if (!name.trim()) return;

            const edit = { id: nextId.current++, op, name: name.trim(), tagId, notThem };

            setError(null);
            setPending((current) => [...current, edit]);
            mutation.mutate(edit);
        },
        [mutation]
    );

    const add = useCallback(
        (name: string) => {
            // Already on it, or already on its way: nothing to send.
            if (!chips.some((chip) => sameName(chip.name, name))) send("add", name);
        },
        [chips, send]
    );

    /** Taken off; `notThem: false` for a plain untag, which the faces may suggest again. */
    const remove = useCallback(
        ({ name, tagId }: Pick<ItemTagChip, "name" | "tagId">, notThem?: boolean) =>
            send("remove", name, tagId, notThem),
        [send]
    );

    return { chips, add, remove, error };
};

/**
 * The suggestion lists, after a chip is saved.
 *
 * Marked stale, not refetched. The box being typed in holds one of these, and refetching it
 * under the dropdown after every chip replaced its options while somebody was choosing from
 * them. A name coined here is already on the item; the lists pick it up the next time a box is
 * opened or the window regains focus.
 *
 * Except after a removal, which can retire the tag (`pruneUnused`) and would leave it offered as
 * a suggestion. A removal is a click on ×, not typing, so there is no open dropdown for the
 * refetch to disturb.
 */
const refreshSuggestions = (
    queryClient: ReturnType<typeof useQueryClient>,
    kind: string,
    op: EditOp,
    /**
     * The tags the save put on or took off, when the caller can tell. With them, only what one
     * item's edit can move is marked stale -- this facet's suggestions, the counts in the browse
     * and management lists, and those tags' own pages -- rather than the whole vocabulary, which
     * sent every tag page, face list and companion strip back to the NAS on the next visit
     * (2026-11-28). `null` marks all of `tags.all()`, as before.
     */
    touched: string[] | null = null
): void => {
    const stale = (queryKey: readonly unknown[]) =>
        void queryClient.invalidateQueries({ queryKey, refetchType: "none" });

    if (touched === null) {
        stale(queryKeys.tags.all());
    } else {
        stale(queryKeys.tags.byKind(kind));
        stale(queryKeys.tags.browseAll());
        stale(queryKeys.tags.listAll());
        stale(queryKeys.tags.selectionAll());
        for (const tagId of touched) {
            stale(queryKeys.tags.profileOf(tagId));
            stale(queryKeys.tags.matching(tagId));
        }
        // Any facet's: a performer's page names keywords and sources, and a keyword's its people.
        stale(queryKeys.tags.companionsAll());
        stale(queryKeys.tags.keywordsReachableAll());
        // A removal can retire the facet's last tag (`pruneUnused`).
        if (op === "remove") stale(queryKeys.tags.kinds());
    }

    if (op === "remove") {
        void queryClient.invalidateQueries({ queryKey: queryKeys.tags.byKind(kind) });
    }
};

/** This facet's tag ids that one list has and the other does not, either way round. */
const movedBetween = (before: MediaTag[], after: MediaTag[], kind: string): string[] => {
    const ids = (tags: MediaTag[]) =>
        new Set(tags.filter((tag) => tag.kind === kind).map((tag) => tag.tagId));
    const was = ids(before);
    const now = ids(after);

    return [...[...now].filter((id) => !was.has(id)), ...[...was].filter((id) => !now.has(id))];
};

export const useItemFacetTags = (mediaId: string, kind: string, saved: MediaTag[]) => {
    const queryClient = useQueryClient();

    return useQueuedFacetTags({
        queue: `item-tags:${mediaId}:${kind}`,
        url: `/api/media/${mediaId}/tags`,
        kind,
        saved,
        onSaved: (tags, op) => {
            /**
             * The response is the item's whole tag list as stored, written in rather than
             * refetched. A refetch already in flight began before this write and would land
             * after it with the old list, so it is cancelled first.
             */
            void queryClient.cancelQueries({ queryKey: queryKeys.media.detail(mediaId) });
            const before = queryClient.getQueryData<MediaDetail>(
                queryKeys.media.detail(mediaId)
            )?.tags;
            queryClient.setQueryData<MediaDetail>(queryKeys.media.detail(mediaId), (current) =>
                current ? { ...current, tags } : current
            );

            // Every filter's counts move, but nobody is reading them while tagging: marked stale
            // for the panel's next opening rather than refetched under every chip. See
            // docs/CACHE_KEYS.md "Tag edits on one item".
            void queryClient.invalidateQueries({
                queryKey: queryKeys.media.facets(),
                refetchType: "none",
            });
            // A performer on or off moves who the faces say is in it (§5f "People in this item").
            if (kind === "performer") {
                void queryClient.invalidateQueries({ queryKey: queryKeys.media.people(mediaId) });
            }
            refreshSuggestions(
                queryClient,
                kind,
                op,
                before ? movedBetween(before, tags, kind) : null
            );
        },
    });
};

/**
 * One facet's tags on one clip (§14d "Tagging clips").
 *
 * The clip detail takes the stored list directly; the browser's pages, its tag chips, the filter
 * panel's facets and the item page's strip (which rides `media.detail`) are invalidated. See docs/CACHE_KEYS.md
 * "Tag edits on one clip".
 */
export const useClipFacetTags = (
    clipId: string,
    mediaId: string,
    kind: string,
    saved: ClipTag[]
) => {
    const queryClient = useQueryClient();

    return useQueuedFacetTags({
        queue: `clip-tags:${clipId}:${kind}`,
        url: `/api/clips/${clipId}/tags`,
        kind,
        saved,
        onSaved: (tags, op) => {
            void queryClient.cancelQueries({ queryKey: queryKeys.clips.detail(clipId) });
            queryClient.setQueryData<ClipDetail>(queryKeys.clips.detail(clipId), (current) =>
                current ? { ...current, tags } : current
            );
            void queryClient.invalidateQueries({ queryKey: queryKeys.clips.all() });
            void queryClient.invalidateQueries({ queryKey: queryKeys.media.libraryAll() });
            // The Clips and All tabs' filter panel lists and counts clip tags.
            void queryClient.invalidateQueries({ queryKey: queryKeys.media.facets() });
            void queryClient.invalidateQueries({ queryKey: queryKeys.media.detail(mediaId) });
            refreshSuggestions(queryClient, kind, op);
        },
    });
};
