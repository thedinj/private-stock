"use client";

import type { StageFlashControl } from "@/lib/stage/useStageFlash";
import { useStageKeys } from "@/lib/stage/useStageKeys";
import { useStageSuggestion } from "@/lib/stage/useStageSuggestion";

import { StageSuggestion } from "./StageSuggestion";

/**
 * The viewer's question about a performer, on a full screen (§14b "One overlay"). In the page the
 * People panel asks it. A component of its own so that it is only asked while it is mounted.
 */
export const StageAsk: React.FC<{
    itemId: string;
    flash: StageFlashControl;
    /** False while something over the stage has the keyboard. */
    hotkeys: boolean;
}> = ({ itemId, flash, hotkeys }) => {
    const suggestion = useStageSuggestion({ itemId, flash });

    useStageKeys("viewer", { confirm: () => suggestion?.onYes() }, hotkeys);

    return suggestion && <StageSuggestion {...suggestion} />;
};
