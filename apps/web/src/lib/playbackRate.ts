import { snapChoice } from "./snapChoice";

/**
 * The speeds on offer, and how the keys step between them (§14b) -- the viewer's and the
 * tasting's alike.
 *
 * Down to a tenth: the slow end is for studying a moment -- a fall, a trick, a face -- frame by
 * frame without pausing, and a quarter speed is often still too quick for that. Browsers
 * accept rates down to about 0.0625; a tenth is the slowest that still reads as motion.
 */
export const SPEEDS = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as const;
export type Speed = (typeof SPEEDS)[number];

/**
 * The speed a tap on the speed button switches to from 1×, and back from (§14b): whichever was
 * last chosen from its strip. Never 1× itself, or the tap would do nothing. Half to begin with:
 * slow enough to study a moment, quick enough still to be watching.
 */
export const ALTERNATE_SPEEDS = SPEEDS.filter((rate) => rate !== 1);
export const DEFAULT_ALTERNATE_SPEED: Speed = 0.5;

export const snapAlternateSpeed = (value: number | string | null | undefined): Speed =>
    snapChoice(value, ALTERNATE_SPEEDS, DEFAULT_ALTERNATE_SPEED);

const MIN_RATE = 0.1;
const MAX_RATE = 4;

/** Quarters, and below a quarter the one slower step the menu offers. */
export const slowerRate = (rate: number): number =>
    rate <= 0.25 ? MIN_RATE : Math.max(0.25, rate - 0.25);

export const fasterRate = (rate: number): number =>
    rate < 0.25 ? 0.25 : Math.min(MAX_RATE, rate + 0.25);
