"use client";

import { useState } from "react";

import { roomRuns } from "@/lib/activeDomain";
import { useAuth } from "@/lib/api/AuthProvider";
import { useDecideItemPeople, useItemPeople } from "@/lib/api/faces";
import { facesOf, stageSuggestion } from "@/lib/faces/itemPerson";

import type { StageFlashControl } from "./useStageFlash";

/**
 * The one performer to ask about on a full screen, for an administrator (§5f, §14g "Judging
 * while tasting"): somebody the item looks clearly like and does not carry. The item's people,
 * read as the item page's panel reads them, and answered by the panel's own request, so it is
 * one decision in History wherever it was made.
 */

export interface StageSuggestionCard {
    name: string;
    pictureUrl: string | null;
    busy: boolean;
    onYes: () => void;
    onNo: () => void;
}

interface Options {
    /** The item on the stage, or null to ask nothing. */
    itemId: string | null;
    /** What comes next, read ahead so the question is there on arrival. */
    nextId?: string | null;
    flash: Pick<StageFlashControl, "show" | "settle" | "refuse">;
    /** A yes was pressed. */
    onYes?: (itemId: string) => void;
    /** The yes was stored: the item carries this performer now. */
    onTagged?: (itemId: string, name: string) => void;
}

export const useStageSuggestion = ({
    itemId,
    nextId = null,
    flash,
    onYes,
    onTagged,
}: Options): StageSuggestionCard | null => {
    const { hasScope } = useAuth();
    const asks = hasScope("admin") && roomRuns("faces");
    const people = useItemPeople(itemId ?? "", asks && itemId !== null);

    useItemPeople(nextId ?? "", asks && itemId !== null && nextId !== null);

    const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
    const [dismissedFor, setDismissedFor] = useState(itemId);

    if (dismissedFor !== itemId) {
        setDismissedFor(itemId);
        setDismissed(new Set());
    }

    const decide = useDecideItemPeople(itemId ?? "");
    const suggested =
        asks && itemId !== null ? stageSuggestion(people.data?.people, dismissed) : null;

    if (!suggested || itemId === null) return null;

    const { performer } = suggested;

    const answer = (yes: boolean) => {
        if (decide.isPending) return;

        const key = flash.show({
            state: "pending",
            subject: "note",
            text: yes ? `Tagged ${performer.name}` : `Not ${performer.name}`,
        });

        setDismissed((previous) => new Set([...previous, performer.id]));
        if (yes) onYes?.(itemId);

        decide.mutate(
            { action: yes ? "is" : "isNot", tagId: performer.id, person: facesOf(suggested) },
            {
                onSuccess: () => {
                    flash.settle(key, "saved");
                    if (yes) onTagged?.(itemId, performer.name);
                },
                onError: () => {
                    setDismissed(
                        (previous) => new Set([...previous].filter((id) => id !== performer.id))
                    );
                    flash.refuse(key, `Could not save ${performer.name}.`);
                },
            }
        );
    };

    return {
        name: performer.name,
        pictureUrl: performer.pictureUrl,
        busy: decide.isPending,
        onYes: () => answer(true),
        onNo: () => answer(false),
    };
};
