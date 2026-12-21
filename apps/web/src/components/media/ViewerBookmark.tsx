"use client";

import { useEffect } from "react";
import { ActionIcon } from "@mantine/core";

import { ViewerKeyTip } from "@/components/KeyTip";
import { useBookmark, useSetBookmark } from "@/lib/api/bookmarks";
import { useSavedFilters } from "@/lib/api/savedFilters";
import { bookmarkTargetOf } from "@/lib/bookmarkTarget";
import { TOUCH_TARGET } from "@/theme";

interface ViewerBookmarkProps {
    /** The address the viewer was opened from: the list a bookmark goes in. */
    returnTo: string | null;
    mediaId: string;
    narrow: boolean;
    /** Where the page's `b` key reaches this control's toggle. */
    toggleRef: React.MutableRefObject<(() => void) | null>;
}

/**
 * Bookmark your place here (§14c "A bookmark"), beside "23 of 312" in the viewer's bar.
 *
 * Only when the viewer was opened from a list that keeps one -- a saved view as saved, a playlist
 * in its stored order -- and otherwise nothing is drawn. Pressed on the bookmarked item it takes
 * the bookmark out; anywhere else it moves it here. This is how a phone sets one: a tile there
 * has no hover to offer the ribbon by.
 */
export const ViewerBookmark: React.FC<ViewerBookmarkProps> = ({
    returnTo,
    mediaId,
    narrow,
    toggleRef,
}) => {
    const { data: savedFilters } = useSavedFilters();
    const target = bookmarkTargetOf(returnTo, savedFilters?.filters);
    const kind = target?.kind ?? "filter";
    const collectionId = target?.collectionId ?? null;
    const { data } = useBookmark(kind, collectionId, target !== null);
    const setBookmark = useSetBookmark(kind, collectionId);
    const here = data?.bookmark?.mediaId === mediaId;

    const toggle = target === null ? null : () => setBookmark.mutate(here ? null : mediaId);

    useEffect(() => {
        toggleRef.current = toggle;

        return () => {
            toggleRef.current = null;
        };
    });

    if (toggle === null) {
        return null;
    }

    return (
        <ViewerKeyTip action="bookmark" label={here ? "Remove bookmark" : "Bookmark here"}>
            <ActionIcon
                variant={here ? "filled" : "subtle"}
                color={here ? "verdigris" : "gray"}
                size={narrow ? TOUCH_TARGET : "lg"}
                aria-label={here ? "Remove bookmark" : "Bookmark here"}
                aria-pressed={here}
                loading={setBookmark.isPending}
                onClick={toggle}
            >
                <svg width="14" height="20" viewBox="0 0 18 26" aria-hidden="true">
                    <path
                        d="M1 0v24l8-5.6 8 5.6V0"
                        fill={here ? "currentColor" : "none"}
                        stroke="currentColor"
                        strokeWidth="1.8"
                    />
                </svg>
            </ActionIcon>
        </ViewerKeyTip>
    );
};
