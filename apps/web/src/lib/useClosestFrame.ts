"use client";

import { useRef } from "react";
import { useMutation } from "@tanstack/react-query";

import type { ClosestFrame, MediaKind } from "@private-stock/core";

import { ApiError, api } from "@/lib/api/client";

/**
 * "Closest frame" (§5e "The jump and the neighbourhood"): one press opens the single best match
 * for the moment on screen, in another item, at its moment.
 *
 * Remembers where this visit has jumped and asks the server to skip those, so a second press
 * walks on instead of going back -- the nearest frame to B is usually in A. Kept for as long as
 * the viewer is open: stepping replaces the item but keeps the page, and this with it.
 *
 * A mutation rather than a query: it is asked once per press and never cached, since the same
 * moment asked again with more skipped is a different answer.
 */
export const useClosestFrame = ({
    mediaId,
    positionRef,
    onJump,
    onNothing,
}: {
    mediaId: string;
    /** The playhead, in ms, read at the press. */
    positionRef: React.RefObject<number>;
    onJump: (target: NonNullable<ClosestFrame["match"]>) => void;
    /** Why there was nowhere to go. */
    onNothing: (why: string) => void;
}): { find: (kind: MediaKind) => void; finding: boolean } => {
    const visited = useRef<Set<string>>(new Set());

    const { mutate, isPending } = useMutation({
        mutationFn: (kind: MediaKind) => {
            visited.current.add(mediaId);
            const params = new URLSearchParams({ skip: [...visited.current].join(",") });

            if (kind === "video") params.set("at", String(Math.round(positionRef.current ?? 0)));

            return api<ClosestFrame>(`/api/media/${mediaId}/closest?${params.toString()}`);
        },
        onSuccess: ({ match }) => {
            if (match === null) {
                onNothing("Nothing else looks like this that you haven't jumped to already.");

                return;
            }

            visited.current.add(match.id);
            onJump(match);
        },
        onError: (error) =>
            onNothing(
                error instanceof ApiError
                    ? error.displayMessage
                    : "The jump didn't work. Try again."
            ),
    });

    return {
        find: (kind) => {
            if (!isPending) mutate(kind);
        },
        finding: isPending,
    };
};
