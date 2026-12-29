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
 * `load()` does: it drops the request and opens the file again.
 *
 * **Reopening is dear, and wrong for a seek that is only slow**: it throws away what was buffered
 * and has to read the file's index again. So it waits for somebody to ask again on purpose, after
 * a long wait. A drag does not count until it is let go -- a mouse asks sixty times a second
 * whether or not anything is wrong -- and each reopening is given twice as long as the last, or a
 * slow disk would be asked to start over for ever.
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
export const LOST_SEEK_MS = 8_000;

export interface Seeker {
    /** Go to `ms`, after the seek in flight if there is one. `dragging`: more are coming. */
    seek: (ms: number, dragging?: boolean) => void;
    /** The drag was let go: what it last asked for was meant. */
    settle: () => void;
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
    /** Doubled by each reopening, until a seek lands. */
    let patienceMs = LOST_SEEK_MS;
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
        patienceMs *= 2;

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
        patienceMs = LOST_SEEK_MS;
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

    const arm = () => {
        if (pending === null || !busy()) return;

        timer ??= setTimeout(reopen, Math.max(0, patienceMs - waitedMs()));
    };

    video.addEventListener("seeking", onSeeking);
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("loadedmetadata", onLoaded);

    return {
        seek: (ms, dragging = false) => {
            if (!busy()) {
                apply(ms);

                return;
            }

            pending = ms;

            if (dragging) disarm();
            else arm();
        },
        settle: arm,
        jump: (ms) => {
            if (reopening) {
                pending = ms;
            } else if (video.seeking && waitedMs() >= patienceMs) {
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
