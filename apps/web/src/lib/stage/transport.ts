import { fasterRate, slowerRate } from "@/lib/playbackRate";

import type { StageKeyHandlers } from "./useStageKeys";

/**
 * What a transport can be asked to do, whatever is behind it: a file, a span of one, a reel's
 * run, a taste, a film on a TV (§14b "One player"). Each stage says how it moves; what a key or
 * a button asks for -- how far an arrow goes, what the number row means -- is said once, here.
 */
export interface StageTransport {
    togglePlay: () => void;
    /** On or back by so many milliseconds; the stage clamps it to what it is playing. */
    seekBy: (ms: number) => void;
    /** To so far through, 0 to 1. */
    seekToFraction: (fraction: number) => void;
    /** One frame back or on; null where that means nothing -- playing, or on a TV. */
    stepFrame: ((direction: 1 | -1) => void) | null;
    /** Null where the speed is not ours to set. */
    changeRate: ((next: (rate: number) => number) => void) | null;
    toggleMute: () => void;
    backSeconds: number;
    forwardSeconds: number;
}

const SEEK_MS = 5_000;
const LONG_SEEK_MS = 30_000;

/** The transport's keys, for `useStageKeys`. */
export const transportKeys = (transport: StageTransport): StageKeyHandlers => ({
    play: transport.togglePlay,
    seek: (press) =>
        transport.seekBy(
            (press.startsWith("Shift+") ? LONG_SEEK_MS : SEEK_MS) *
                (press.endsWith("Left") ? -1 : 1)
        ),
    jump: (press) =>
        transport.seekBy(
            (press === "j" ? -transport.backSeconds : transport.forwardSeconds) * 1_000
        ),
    percent: (press) => transport.seekToFraction(Number(press.slice(-1)) / 10),
    frame: (press) => transport.stepFrame?.(press === "," ? -1 : 1),
    speed: (press) =>
        transport.changeRate?.(press === "-" || press === "_" ? slowerRate : fasterRate),
    mute: transport.toggleMute,
});
