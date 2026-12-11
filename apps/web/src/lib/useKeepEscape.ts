import { useEffect } from "react";

/** The Keyboard Lock API, which TypeScript's DOM types leave out: Chromium's, over HTTPS only. */
interface KeyboardLock {
    lock?: (codes: string[]) => Promise<void>;
    unlock?: () => void;
}

/**
 * Escape goes to the page rather than to the browser's full screen, while `active` (§14 "Hotkeys").
 *
 * A full screen takes Escape before any listener can refuse it, so a box opened over one lost the
 * screen when it was dismissed. Locking the key is the only way to be given it; holding it down
 * still leaves, which the browser insists on. Where there is no lock (Firefox, Safari, plain
 * HTTP) nothing changes: the press closes the box and leaves the full screen too.
 */
export const useKeepEscape = (active: boolean): void => {
    useEffect(() => {
        const keyboard = (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard;

        if (!active || !keyboard?.lock || !document.fullscreenElement) return;

        let down = false;

        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") down = event.type === "keydown";
        };

        window.addEventListener("keydown", onKey, true);
        window.addEventListener("keyup", onKey, true);
        // Refused: as if there were no lock.
        keyboard.lock(["Escape"]).catch(() => undefined);

        return () => {
            window.removeEventListener("keydown", onKey, true);
            window.removeEventListener("keyup", onKey, true);

            const release = () => keyboard.unlock?.();

            if (!down) {
                release();
                return;
            }

            // Closed by Escape, and it is still down: given back now, the key's repeat would
            // leave the full screen after all.
            const onUp = (event: KeyboardEvent) => {
                if (event.key !== "Escape") return;

                window.removeEventListener("keyup", onUp, true);
                release();
            };

            window.addEventListener("keyup", onUp, true);
        };
    }, [active]);
};
