import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Back closes overlays, through one shared history entry (§14): handing one overlay over to
 * another in the same render must not close the second.
 */

/** A browser's history, enough of it: `back()` is asynchronous, as it is in a browser. */
const fakeWindow = () => {
    const entries: unknown[] = [null];
    let index = 0;
    const listeners = new Set<() => void>();

    const win: {
        history: {
            readonly state: unknown;
            readonly length: number;
            pushState: (state: unknown) => void;
            back: () => void;
            go: (delta: number) => void;
        };
        addEventListener: (type: string, listener: () => void) => void;
        removeEventListener: (type: string, listener: () => void) => void;
        setTimeout: (fn: () => void, ms: number) => void;
    } = {
        history: {
            get state() {
                return entries[index];
            },
            get length() {
                return index + 1;
            },
            pushState: (state: unknown) => {
                entries.splice(index + 1, entries.length, state);
                index += 1;
            },
            back: () => win.history.go(-1),
            go: (delta: number) => {
                setTimeout(() => {
                    index = Math.min(entries.length - 1, Math.max(0, index + delta));
                    for (const listener of [...listeners]) listener();
                }, 0);
            },
        },
        addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
        removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
        setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    };

    return win;
};

let win: ReturnType<typeof fakeWindow>;

beforeEach(() => {
    vi.useFakeTimers();
    win = fakeWindow();
    vi.stubGlobal("window", win);
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

const { overlayHistory } = await import("./useCloseOnBack");

describe("closing overlays on Back", () => {
    it("closes what is open when Back is pressed, and leaves the history as it was", async () => {
        const close = { current: vi.fn() };

        overlayHistory.register(close);
        expect(win.history.length).toBe(2);

        win.history.back();
        await vi.runAllTimersAsync();

        expect(close.current).toHaveBeenCalledOnce();
        expect(win.history.length).toBe(1);
    });

    it("takes its entry back off when closed by its own button", async () => {
        const close = { current: vi.fn() };

        overlayHistory.register(close);
        overlayHistory.unregister(close);
        await vi.runAllTimersAsync();

        expect(close.current).not.toHaveBeenCalled();
        expect(win.history.length).toBe(1);
    });

    it("keeps the entry for an overlay that opens as another closes", async () => {
        const look = { current: vi.fn() };
        const drawer = { current: vi.fn() };

        overlayHistory.register(look);
        // "Play it here": the look closes and the drawer opens in one render.
        overlayHistory.unregister(look);
        overlayHistory.register(drawer);
        await vi.runAllTimersAsync();

        expect(drawer.current).not.toHaveBeenCalled();
        expect(win.history.length).toBe(2);

        win.history.back();
        await vi.runAllTimersAsync();

        expect(drawer.current).toHaveBeenCalledOnce();
        expect(look.current).not.toHaveBeenCalled();
        expect(win.history.length).toBe(1);
    });
});

describe("stepping back inside an overlay", () => {
    it("undoes the newest step on Back and keeps the overlay open", async () => {
        const close = { current: vi.fn() };
        const item = { current: vi.fn() };
        const moment = { current: vi.fn() };

        overlayHistory.register(close);
        overlayHistory.registerStep(item);
        overlayHistory.registerStep(moment);
        expect(win.history.length).toBe(4);

        win.history.back();
        await vi.runAllTimersAsync();

        expect(moment.current).toHaveBeenCalledOnce();
        expect(item.current).not.toHaveBeenCalled();
        expect(close.current).not.toHaveBeenCalled();
        expect(win.history.length).toBe(3);

        win.history.back();
        await vi.runAllTimersAsync();

        expect(item.current).toHaveBeenCalledOnce();
        expect(close.current).not.toHaveBeenCalled();

        win.history.back();
        await vi.runAllTimersAsync();

        expect(close.current).toHaveBeenCalledOnce();
        expect(win.history.length).toBe(1);
    });

    it("takes a step's entry off when it is stepped back from by a button", async () => {
        const close = { current: vi.fn() };
        const item = { current: vi.fn() };

        overlayHistory.register(close);
        overlayHistory.registerStep(item);
        overlayHistory.unregisterStep(item);
        await vi.runAllTimersAsync();

        expect(item.current).not.toHaveBeenCalled();
        expect(close.current).not.toHaveBeenCalled();
        expect(win.history.length).toBe(2);

        overlayHistory.unregister(close);
        await vi.runAllTimersAsync();

        expect(win.history.length).toBe(1);
    });

    it("leaves the history as it began when closed two steps in", async () => {
        const close = { current: vi.fn() };
        const item = { current: vi.fn() };
        const moment = { current: vi.fn() };

        overlayHistory.register(close);
        overlayHistory.registerStep(item);
        overlayHistory.registerStep(moment);
        // Saved: everything closes in one render.
        overlayHistory.unregisterStep(moment);
        overlayHistory.unregisterStep(item);
        overlayHistory.unregister(close);
        await vi.runAllTimersAsync();

        expect(win.history.length).toBe(1);
        expect(close.current).not.toHaveBeenCalled();
    });

    it("reuses the entry of a step undone in the same render as another is taken", async () => {
        const close = { current: vi.fn() };
        const first = { current: vi.fn() };
        const second = { current: vi.fn() };

        overlayHistory.register(close);
        overlayHistory.registerStep(first);
        overlayHistory.unregisterStep(first);
        overlayHistory.registerStep(second);
        await vi.runAllTimersAsync();

        expect(win.history.length).toBe(3);

        win.history.back();
        await vi.runAllTimersAsync();

        expect(second.current).toHaveBeenCalledOnce();
        expect(close.current).not.toHaveBeenCalled();

        overlayHistory.unregister(close);
        await vi.runAllTimersAsync();

        expect(win.history.length).toBe(1);
    });

    it("keeps a step taken while stepping back by a button is still travelling", async () => {
        const close = { current: vi.fn() };
        const first = { current: vi.fn() };
        const second = { current: vi.fn() };

        overlayHistory.register(close);
        overlayHistory.registerStep(first);
        // "← Back", then another pick before the traversal lands.
        overlayHistory.unregisterStep(first);
        await vi.advanceTimersToNextTimerAsync();
        overlayHistory.registerStep(second);
        await vi.runAllTimersAsync();

        expect(second.current).not.toHaveBeenCalled();
        expect(win.history.length).toBe(3);

        win.history.back();
        await vi.runAllTimersAsync();

        expect(second.current).toHaveBeenCalledOnce();
        expect(close.current).not.toHaveBeenCalled();

        overlayHistory.unregister(close);
        await vi.runAllTimersAsync();

        expect(win.history.length).toBe(1);
    });
});
