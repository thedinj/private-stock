import { useLayoutEffect, useSyncExternalStore } from "react";

/**
 * Whether something else has the bottom of a phone's screen (§14 "The menu"): a selection's
 * actions, a review's Save. The menu's bar gives way to it, rather than the two stacking up on
 * the shortest screen there is. Counted, so one bar replacing another does not flash the menu.
 */
let holders = 0;
const listeners = new Set<() => void>();

const change = (by: number): void => {
    holders += by;
    listeners.forEach((listener) => listener());
};

export const useHoldBottomBar = (): void => {
    useLayoutEffect(() => {
        change(1);

        return () => change(-1);
    }, []);
};

export const useBottomBarHeld = (): boolean =>
    useSyncExternalStore(
        (listener) => {
            listeners.add(listener);

            return () => {
                listeners.delete(listener);
            };
        },
        () => holders > 0,
        () => false
    );
