"use client";

import { useQuery } from "@tanstack/react-query";

import type { LibraryListResponse } from "@private-stock/core";

import { SectionHead } from "@/components/library/LibraryRoom";
import { ClipCard } from "@/components/media/ClipCard";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { clipHref } from "@/lib/clipPage";
import { GRID_GAP, GRID_TRACKS } from "@/lib/gridGeometry";
import { tagClipsHref, tagClipsView } from "@/lib/tagBrowseView";

/** A row's worth: one shelf, as the item shelves above it are. */
const SHELF_CLIPS = 12;

/**
 * Your clips carrying this tag, on its page (§14e "What a kind is").
 *
 * Tagged themselves or cut from a video that is, as the counts above count them, newest first. Its own request, under the
 * library's prefix, so tagging a clip anywhere refreshes it; absent when you have none, since
 * an empty shelf says nothing the counts above do not.
 */
export const TagClipsShelf: React.FC<{ tagId: string }> = ({ tagId }) => {
    const params = new URLSearchParams({
        kind: "clip",
        tags: tagId,
        orVideo: tagId,
        limit: String(SHELF_CLIPS),
    });
    const { data } = useQuery({
        queryKey: queryKeys.media.libraryPage(`shelf:${params.toString()}`, 0),
        queryFn: () => api<LibraryListResponse>(`/api/library?${params.toString()}`),
    });
    // Opening one carries on through this tag's clips, as the Clips tab filtered to it would.
    const run = tagClipsView(tagId);

    const clips = (data?.items ?? []).flatMap((entry) =>
        entry.type === "clip" ? [entry.clip] : []
    );

    if (clips.length === 0) {
        return null;
    }

    return (
        <div>
            <SectionHead title="Your clips" href={tagClipsHref(tagId)} />
            <div style={{ display: "grid", gridTemplateColumns: GRID_TRACKS, gap: GRID_GAP }}>
                {clips.map((clip) => (
                    <ClipCard
                        key={clip.id}
                        clip={clip}
                        href={clipHref(clip.id, run)}
                        // The shelves above are covers, still until pointed at. No checkbox: a
                        // shelf is for looking and playing; ticking is the Clips tab's.
                        gallery={false}
                    />
                ))}
            </div>
        </div>
    );
};
