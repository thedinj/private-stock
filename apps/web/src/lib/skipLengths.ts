import { snapChoice } from "./snapChoice";

/**
 * How far the player's two jump buttons go, each chosen on its own (§14b).
 *
 * Two lengths rather than one because they do two jobs: back is "what did I just miss", which
 * wants a second or three, and forward is "get past this", which wants ten or more. One shared
 * length would have to be changed back and forth between them.
 *
 * Both buttons offer the same closed set, though: each direction had its own at first, and the
 * gaps were felt -- no second-long nudge forward, no minute back. Closed, like the dwell, so any
 * stored value is one the chooser can show as selected and none can be zero.
 */
export const SKIP_CHOICES = [1, 2, 3, 5, 10, 15, 30, 60, 90] as const;
export type SkipSeconds = (typeof SKIP_CHOICES)[number];

/** Ten each way: what the buttons did before they could be changed, so nothing moves until asked. */
export const DEFAULT_SKIP_BACK: SkipSeconds = 10;
export const DEFAULT_SKIP_FORWARD: SkipSeconds = 10;

export const snapSkipBack = (value: number | string | null | undefined): SkipSeconds =>
    snapChoice(value, SKIP_CHOICES, DEFAULT_SKIP_BACK);

export const snapSkipForward = (value: number | string | null | undefined): SkipSeconds =>
    snapChoice(value, SKIP_CHOICES, DEFAULT_SKIP_FORWARD);
