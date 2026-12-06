"use client";

import { useCallback, useMemo, useRef, useState } from "react";

import type { StageFlashMessage, StageFlashState } from "@/components/media/StageFlash";

/**
 * The word over the picture that something was done, and settling it (§14b, `StageFlash`).
 *
 * Dropped when the item changes, during render rather than in an effect so the next item never
 * paints with the last one's message: a save that settles after the stage has moved on must not
 * appear over the next picture claiming to be about it, and coming back must not replay a burst.
 */

/** A message without its key, which is this hook's to give. */
type WithoutKey<M> = M extends StageFlashMessage ? Omit<M, "key"> : never;
export type StageFlashContent = WithoutKey<StageFlashMessage>;

export interface StageFlashControl {
    flash: StageFlashMessage | null;
    /** Put a message up, and get the key it is settled by. */
    show: (content: StageFlashContent) => number;
    /** Say how it went -- only if that message is still the one up: a later press replaced it. */
    settle: (key: number, state: StageFlashState) => void;
    /** Replace it with why it did not happen, under the same condition. */
    refuse: (key: number, text: string) => void;
}

export const useStageFlash = (itemId: string | null): StageFlashControl => {
    const [flash, setFlash] = useState<StageFlashMessage | null>(null);
    const [flashFor, setFlashFor] = useState(itemId);
    const count = useRef(0);

    if (flashFor !== itemId) {
        setFlashFor(itemId);
        setFlash(null);
    }

    const show = useCallback((content: StageFlashContent): number => {
        count.current += 1;
        const key = count.current;

        setFlash({ ...content, key });

        return key;
    }, []);

    const settle = useCallback((key: number, state: StageFlashState) => {
        setFlash((shown) => (shown?.key === key ? { ...shown, state } : shown));
    }, []);

    const refuse = useCallback((key: number, text: string) => {
        setFlash((shown) =>
            shown?.key === key ? { key, state: "failed", subject: "refused", text } : shown
        );
    }, []);

    return useMemo(() => ({ flash, show, settle, refuse }), [flash, show, settle, refuse]);
};
