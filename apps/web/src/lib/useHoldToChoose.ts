"use client";

import { useEffect, useRef, useState } from "react";

/** Long enough that a deliberate press never trips it; short enough not to feel like waiting. */
const HOLD_MS = 500;

/**
 * A bar button that does its thing on a press and opens its chooser on a hold or a right-click
 * (§14b) -- the jump buttons' lengths and the speed button's speeds.
 *
 * Returns whether the chooser is open, a way to close it, and the handlers to spread on the
 * button; `onPress` runs only for a press that did not open the chooser. `onChoosingChange` hears
 * every opening and closing, for a stage that holds its bar up while a chooser is open.
 */
export const useHoldToChoose = (
    onPress: () => void,
    onChoosingChange?: (choosing: boolean) => void
): {
    choosing: boolean;
    setChoosing: (choosing: boolean) => void;
    handlers: {
        onPointerDown: (event: React.PointerEvent) => void;
        onPointerUp: () => void;
        onPointerLeave: () => void;
        onPointerCancel: () => void;
        onContextMenu: (event: React.MouseEvent) => void;
        onClick: () => void;
    };
} => {
    const [choosing, setChoosingState] = useState(false);
    const setChoosing = (next: boolean) => {
        setChoosingState(next);
        onChoosingChange?.(next);
    };
    const holdRef = useRef<number | null>(null);
    /**
     * The press that opened the chooser, so letting go of it is not also a press. Cleared on the
     * next press rather than by the click that follows, because a long-press on Android fires
     * `contextmenu` and then no click at all -- and a flag left standing would eat the next tap.
     */
    const heldRef = useRef(false);

    const cancelHold = () => {
        if (holdRef.current !== null) {
            window.clearTimeout(holdRef.current);
            holdRef.current = null;
        }
    };

    useEffect(() => cancelHold, []);

    const choose = () => {
        cancelHold();
        heldRef.current = true;
        setChoosing(true);
    };

    return {
        choosing,
        setChoosing,
        handlers: {
            onPointerDown: (event) => {
                heldRef.current = false;
                if (event.button !== 0) return;
                cancelHold();
                holdRef.current = window.setTimeout(choose, HOLD_MS);
            },
            onPointerUp: cancelHold,
            onPointerLeave: cancelHold,
            onPointerCancel: cancelHold,
            onContextMenu: (event) => {
                event.preventDefault();
                choose();
            },
            onClick: () => {
                if (heldRef.current) {
                    heldRef.current = false;

                    return;
                }

                onPress();
            },
        },
    };
};
