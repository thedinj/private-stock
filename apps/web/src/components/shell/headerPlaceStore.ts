import { useSyncExternalStore } from "react";

/**
 * Where a page may stand something of its own in the header (§14 "The header"): the slot's
 * element, and whether anything is in it.
 *
 * A module-level store, as the folded title is (`foldedTitle.ts`), because the header and the page
 * are in different branches of the tree. The element rather than the content, so what a page puts
 * there is a portal: it stays the page's own, with its state and its context.
 */

interface HeaderPlaceState {
    slot: HTMLElement | null;
    taken: boolean;
}

const EMPTY: HeaderPlaceState = { slot: null, taken: false };

let state = EMPTY;
let holders = 0;
const listeners = new Set<() => void>();

const set = (next: Partial<HeaderPlaceState>): void => {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
};

/** The slot's ref, in the header. */
export const attachHeaderPlace = (slot: HTMLElement | null): void => set({ slot });

/** Counted, so a page arriving before the last one has gone does not find it given up. */
export const takeHeaderPlace = (): (() => void) => {
    holders += 1;
    set({ taken: true });

    return () => {
        holders -= 1;
        set({ taken: holders > 0 });
    };
};

export const useHeaderPlace = (): HeaderPlaceState =>
    useSyncExternalStore(
        (listener) => {
            listeners.add(listener);

            return () => {
                listeners.delete(listener);
            };
        },
        () => state,
        () => EMPTY
    );
