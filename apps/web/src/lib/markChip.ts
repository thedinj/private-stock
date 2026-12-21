import type { MarkFilter } from "@private-stock/core";

import type { ChipState } from "./tagLogic";

/**
 * A mark asked both ways -- favourite or not, unrated or rated -- as the three-state chip the
 * tag sections already use (§14e): off, with, without, and one click moves it along.
 */
export const markChipState = (mark: MarkFilter | null): ChipState =>
    mark === "yes" ? "with" : mark === "no" ? "without" : "off";

/** The chip's next state: off, then yes, then no, then off. */
export const nextMark = (mark: MarkFilter | null): MarkFilter | null =>
    mark === null ? "yes" : mark === "yes" ? "no" : null;
