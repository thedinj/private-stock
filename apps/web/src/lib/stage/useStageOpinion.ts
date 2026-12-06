"use client";

import { useCallback } from "react";

import { pickAccolade } from "@/components/media/StageFlash";
import { useUserMedia, type UserMediaPatch, type UserMediaResult } from "@/lib/api/userMedia";

import type { StageFlashControl } from "./useStageFlash";

/**
 * Rating and hearting the item on a stage (§14b, §14g): the save, and the answer over the
 * picture. The viewer and the tasting both give opinions here, by key and by click, so there is
 * one save, one message and one celebration however it was given.
 *
 * What is *shown* meanwhile stays the stage's own: the viewer reads the request in flight, and
 * the tasting keeps what was pressed over rows it never refetches.
 */

interface OpinionOutcome {
    onStored?: (stored: UserMediaResult) => void;
    onFailed?: () => void;
}

export const useStageOpinion = (
    mediaId: string,
    { show, settle }: Pick<StageFlashControl, "show" | "settle">
) => {
    const save = useUserMedia(mediaId);
    const { mutate } = save;

    const setOpinion = useCallback(
        (patch: UserMediaPatch, outcome: OpinionOutcome = {}) => {
            const key = show(
                "rating" in patch
                    ? {
                          state: "pending",
                          subject: "rating",
                          rating: patch.rating ?? null,
                          accolade: pickAccolade(),
                      }
                    : { state: "pending", subject: "favorite", favorite: !!patch.favorite }
            );

            mutate(patch, {
                onSuccess: (stored) => {
                    outcome.onStored?.(stored);
                    settle(key, "saved");
                },
                onError: () => {
                    outcome.onFailed?.();
                    settle(key, "failed");
                },
            });
        },
        [mutate, show, settle]
    );

    return { setOpinion, pending: save.isPending ? save.variables : undefined };
};
