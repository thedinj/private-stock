import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createSeeker, LOST_SEEK_MS, type SeekSource } from "./seeker";

/** An element whose seeks land only when the test says so. */
const fakeVideo = () => {
    const listeners = new Map<string, Set<() => void>>();
    const fire = (event: string) => listeners.get(event)?.forEach((listener) => listener());
    const state = { time: 0, seeking: false, paused: false, asked: [] as number[] };

    const video: SeekSource = {
        get currentTime() {
            return state.time;
        },
        set currentTime(seconds: number) {
            state.time = seconds;
            state.seeking = true;
            state.asked.push(seconds);
            fire("seeking");
        },
        playbackRate: 1,
        get paused() {
            return state.paused;
        },
        get seeking() {
            return state.seeking;
        },
        load: vi.fn(() => {
            state.time = 0;
            state.seeking = false;
            state.paused = true;
            video.playbackRate = 1;
        }),
        play: vi.fn(() => {
            state.paused = false;

            return Promise.resolve();
        }),
        addEventListener: (type, listener) => {
            listeners.set(type, (listeners.get(type) ?? new Set()).add(listener));
        },
        removeEventListener: (type, listener) => listeners.get(type)?.delete(listener),
    };

    return {
        video,
        state,
        fire,
        land: () => {
            state.seeking = false;
            fire("seeked");
        },
    };
};

describe("createSeeker", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it("applies only the newest target once the seek in flight lands", () => {
        const { video, state, land } = fakeVideo();
        const seeker = createSeeker(video, vi.fn());

        seeker.seek(1_000);
        seeker.seek(2_000);
        seeker.seek(3_000);
        expect(state.asked).toEqual([1]);
        expect(seeker.pendingMs()).toBe(3_000);

        land();
        expect(state.asked).toEqual([1, 3]);
        expect(seeker.pendingMs()).toBeNull();
    });

    it("reopens the file when asked to move again and the seek never lands", () => {
        const { video, state, fire } = fakeVideo();
        const seeker = createSeeker(video, vi.fn());

        video.playbackRate = 1.5;
        seeker.seek(1_000);
        vi.advanceTimersByTime(60_000);
        expect(video.load).not.toHaveBeenCalled();

        seeker.seek(9_000);
        vi.advanceTimersByTime(0);
        expect(video.load).toHaveBeenCalledOnce();
        expect(video.playbackRate).toBe(1.5);

        fire("loadedmetadata");
        expect(state.time).toBe(9);
        expect(video.play).toHaveBeenCalledOnce();
    });

    it("gives a slow seek its time before giving it up", () => {
        const { video, land } = fakeVideo();
        const seeker = createSeeker(video, vi.fn());

        seeker.seek(1_000);
        seeker.seek(2_000);
        vi.advanceTimersByTime(LOST_SEEK_MS - 1);
        land();
        vi.advanceTimersByTime(LOST_SEEK_MS - 1);

        expect(video.load).not.toHaveBeenCalled();
    });

    it("leaves a paused film paused", () => {
        const { video, state, fire } = fakeVideo();
        const seeker = createSeeker(video, vi.fn());

        state.paused = true;
        seeker.seek(1_000);
        seeker.seek(2_000);
        vi.advanceTimersByTime(LOST_SEEK_MS);
        fire("loadedmetadata");

        expect(state.time).toBe(2);
        expect(video.play).not.toHaveBeenCalled();
    });

    it("tries again when the reopening is lost too, and still resumes", () => {
        const { video, state, fire } = fakeVideo();
        const seeker = createSeeker(video, vi.fn());

        seeker.seek(1_000);
        seeker.seek(2_000);
        vi.advanceTimersByTime(LOST_SEEK_MS);
        seeker.seek(3_000);
        // Longer each time, so a file that is only slow to open gets to.
        vi.advanceTimersByTime(LOST_SEEK_MS);
        expect(video.load).toHaveBeenCalledOnce();
        vi.advanceTimersByTime(LOST_SEEK_MS);
        expect(video.load).toHaveBeenCalledTimes(2);

        fire("loadedmetadata");
        expect(state.time).toBe(3);
        expect(video.play).toHaveBeenCalledOnce();
    });

    it("jumps over a seek in flight, and reopens only for a lost one", () => {
        const { video, state } = fakeVideo();
        const seeker = createSeeker(video, vi.fn());

        seeker.jump(1_000);
        seeker.jump(2_000);
        expect(state.asked).toEqual([1, 2]);

        vi.advanceTimersByTime(LOST_SEEK_MS);
        seeker.jump(3_000);
        expect(video.load).toHaveBeenCalledOnce();
        expect(seeker.pendingMs()).toBe(3_000);
    });

    it("never reopens under a drag, only once it is let go", () => {
        const { video } = fakeVideo();
        const seeker = createSeeker(video, vi.fn());

        for (let i = 0; i < 100; i++) {
            seeker.seek(i * 100, true);
            vi.advanceTimersByTime(LOST_SEEK_MS / 10);
        }

        expect(video.load).not.toHaveBeenCalled();

        seeker.settle();
        vi.advanceTimersByTime(0);
        expect(video.load).toHaveBeenCalledOnce();
    });

    it("does nothing after it is disposed", () => {
        const { video, land } = fakeVideo();
        const seeker = createSeeker(video, vi.fn());

        seeker.seek(1_000);
        seeker.seek(2_000);
        seeker.dispose();
        vi.advanceTimersByTime(LOST_SEEK_MS * 2);
        land();

        expect(video.load).not.toHaveBeenCalled();
        expect(video.currentTime).toBe(1);
    });
});
