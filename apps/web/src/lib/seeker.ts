/**
 * Moving a playhead, with at most one seek in flight -- and a way out when that one never lands
 * (§9 "A seek that never lands").
 *
 * A seek outside what is buffered is a new range request, and a mouse dragging the scrubber asks
 * for one per `pointermove`. So each later target replaces the last while the element is busy, and
 * only the newest is applied when it finishes.
 *
 * That leans on every seek finishing, and on a phone one sometimes does not: the connection it
 * was waiting on went away and nothing ever says so. The element then sits in `seeking` for good,
 * and **a new `currentTime` does not free it** -- Chrome goes on waiting for the lost request.
 * `load()` does: it drops the request and opens the file again. That happens only when somebody
 * asks to move again after a long wait, so a seek the NAS is merely slow to answer is left alone.
 */

/** The part of a media element this needs. An interface so a test can supply a fake. */
export interface SeekSource {
    currentTime: number;
    playbackRate: number;
    readonly paused: boolean;
    readonly seeking: boolean;
    load: () => void;
    play: () => Promise<void>;
    addEventListener: (type: string, listener: () => void) => void;
    removeEventListener: (type: string, listener: () => void) => void;
}

/** How long a seek may take before being asked for another means it is lost. */
export const LOST_SEEK_MS = 4_000;

export interface Seeker {
    /** Go to `ms`, after the seek in flight if there is one. */
    seek: (ms: number) => void;
    /** Go to `ms` now, in place of the seek in flight: arriving at a span. */
    jump: (ms: number) => void;
    /** The place asked for and not yet applied, or null. */
    pendingMs: () => number | null;
    dispose: () => void;
}

/** `onRefused`: the file was reopened and the browser would not start it again. */
export const createSeeker = (video: SeekSource, onRefused: () => void): Seeker => {
    let pending: number | null = null;
    /** When the seek in flight, or the reopening, began. */
    let since: number | null = null;
    let reopening = false;
    let resume = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const disarm = () => {
        clearTimeout(timer);
        timer = undefined;
    };

    const apply = (ms: number) => {
        pending = null;
        disarm();
        video.currentTime = ms / 1000;
    };

    const busy = (): boolean => reopening || video.seeking;

    const waitedMs = (): number => {
        // Already seeking when it was handed over: counted from the first time anybody asks.
        since ??= Date.now();

        return Date.now() - since;
    };

    const reopen = () => {
        disarm();

        // Reopening a second time: the first `load()` has already paused it.
        if (!reopening) resume = !video.paused;

        reopening = true;
        since = Date.now();

        const rate = video.playbackRate;

        video.load();
        // `load()` puts the rate back to normal.
        video.playbackRate = rate;
    };

    const onSeeking = () => {
        since = Date.now();
    };

    const onSeeked = () => {
        // Queued by the element before it was reopened, and about the seek that was given up.
        if (reopening) return;

        since = null;
        disarm();

        if (pending !== null) apply(pending);
    };

    const onLoaded = () => {
        if (!reopening) return;

        reopening = false;
        since = null;

        if (pending !== null) apply(pending);
        if (resume) void video.play().catch(onRefused);
    };

    video.addEventListener("seeking", onSeeking);
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("loadedmetadata", onLoaded);

    return {
        seek: (ms) => {
            if (!busy()) {
                apply(ms);

                return;
            }

            pending = ms;
            timer ??= setTimeout(reopen, Math.max(0, LOST_SEEK_MS - waitedMs()));
        },
        jump: (ms) => {
            if (reopening) {
                pending = ms;
            } else if (video.seeking && waitedMs() >= LOST_SEEK_MS) {
                pending = ms;
                reopen();
            } else {
                apply(ms);
            }
        },
        pendingMs: () => pending,
        dispose: () => {
            disarm();
            pending = null;
            video.removeEventListener("seeking", onSeeking);
            video.removeEventListener("seeked", onSeeked);
            video.removeEventListener("loadedmetadata", onLoaded);
        },
    };
};
