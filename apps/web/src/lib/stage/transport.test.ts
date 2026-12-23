import { describe, expect, it, vi } from "vitest";

import { transportKeys, type StageTransport } from "./transport";

const stage = (over: Partial<StageTransport> = {}): StageTransport => ({
    togglePlay: vi.fn(),
    seekBy: vi.fn(),
    seekToFraction: vi.fn(),
    stepFrame: vi.fn(),
    changeRate: vi.fn(),
    toggleMute: vi.fn(),
    backSeconds: 10,
    forwardSeconds: 15,
    ...over,
});

/** The keys are the only thing asked for here, never what the event carried. */
const event = {} as KeyboardEvent;

describe("the transport's keys", () => {
    it.each([
        ["seek", "ArrowLeft", -5_000],
        ["seek", "ArrowRight", 5_000],
        ["seek", "Shift+ArrowLeft", -30_000],
        ["seek", "Shift+ArrowRight", 30_000],
        ["jump", "j", -10_000],
        ["jump", "l", 15_000],
    ] as const)("%s by %s moves %i ms", (action, press, ms) => {
        const transport = stage();

        transportKeys(transport)[action]?.(press, event);
        expect(transport.seekBy).toHaveBeenCalledWith(ms);
    });

    it("reads the number row as tenths", () => {
        const transport = stage();

        transportKeys(transport).percent?.("Digit7", event);
        expect(transport.seekToFraction).toHaveBeenCalledWith(0.7);
    });

    it("steps a frame, and does nothing where there is none to step", () => {
        const transport = stage();

        transportKeys(transport).frame?.(",", event);
        expect(transport.stepFrame).toHaveBeenCalledWith(-1);
        expect(() =>
            transportKeys(stage({ stepFrame: null, changeRate: null })).frame?.(".", event)
        ).not.toThrow();
    });
});
