"use client";

import { useCallback } from "react";

import { pickAccolade } from "@/components/media/StageFlash";
import type { UserMediaPatch } from "@/lib/api/userMedia";

import type { StageFlashControl } from "./useStageFlash";

/**
 * Rating and hearting the item on a stage (§14b, §14g): the save, and the answer over the
 * picture. The viewer, a clip's page and the tasting all give opinions here, by key and by click,
 * so there is one message and one celebration however it was given. Where it is saved is the
 * caller's: an item's opinion and a clip's are different rows.
 *
 * What is *shown* meanwhile stays the stage's own: the viewer reads the request in flight, and
 * the tasting keeps what was pressed over rows it never refetches.
 */

interface OpinionOutcome<Stored> {
    onStored?: (stored: Stored) => void;
    onFailed?: () => void;
}

interface OpinionSave<Stored> {
    mutate: (
        patch: UserMediaPatch,
        outcome: { onSuccess: (stored: Stored) => void; onError: () => void }
    ) => void;
}

export const useStageOpinion = <Stored>(
    { mutate }: OpinionSave<Stored>,
    { show, settle }: Pick<StageFlashControl, "show" | "settle">
) => {
    return useCallback(
        (patch: UserMediaPatch, outcome: OpinionOutcome<Stored> = {}) => {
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
};
