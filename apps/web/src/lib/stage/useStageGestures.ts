"use client";

import { useRef } from "react";

/**
 * A finger on a picture that has the whole screen: swiping across it steps through the set, and
 * double-tapping either side seeks (§14 "Hotkeys need touch equivalents"). The viewer's and the
 * tasting's alike.
 *
 * Touches on the bar, or in a menu it opened -- a portal, whose events reach here through React
 * -- are not touches on the picture.
 */

/** Horizontal travel that makes a touch a swipe. */
const SWIPE_PX = 60;

const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 40;

const onPicture = (event: React.SyntheticEvent): boolean =>
    event.target instanceof Element &&
    event.currentTarget.contains(event.target) &&
    event.target.closest("[data-stage-controls]") === null;

/** `onStep` is null where a swipe does nothing: in the page, where it scrolls. */
export const useSwipe = (onStep: ((direction: 1 | -1) => void) | null) => {
    const start = useRef<{ id: number; x: number; y: number } | null>(null);
    const swiped = useRef(false);

    return {
        onPointerDown: (event: React.PointerEvent) => {
            // A second finger is a pinch, and neither of them is a swipe.
            if (!event.isPrimary) {
                start.current = null;

                return;
            }

            swiped.current = false;
            start.current =
                onStep && event.pointerType !== "mouse" && onPicture(event)
                    ? { id: event.pointerId, x: event.clientX, y: event.clientY }
                    : null;
        },
        onPointerUp: (event: React.PointerEvent) => {
            const from = start.current;

            start.current = null;

            if (!from || from.id !== event.pointerId || !onStep) return;

            const dx = event.clientX - from.x;
            const dy = event.clientY - from.y;

            if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy)) {
                swiped.current = true;
                onStep(dx < 0 ? 1 : -1);
            }
        },
        onPointerCancel: () => {
            start.current = null;
        },
        /** Whether the touch now ending was a swipe, and so not also a tap. */
        wasSwipe: () => swiped.current,
    };
};

/** Only in the outer thirds, so a double-tap in the middle is still two taps. */
export const useDoubleTap = (onSide: (direction: 1 | -1) => void) => {
    const last = useRef<{ time: number; x: number } | null>(null);

    return (event: React.TouchEvent) => {
        const touch = event.changedTouches[0];

        if (!touch || !onPicture(event)) return;

        const now = Date.now();
        const previous = last.current;

        last.current = { time: now, x: touch.clientX };

        if (
            !previous ||
            now - previous.time > DOUBLE_TAP_MS ||
            Math.abs(touch.clientX - previous.x) > DOUBLE_TAP_PX
        ) {
            return;
        }

        const bounds = event.currentTarget.getBoundingClientRect();
        const across = (touch.clientX - bounds.left) / bounds.width;

        if (across < 0.33) onSide(-1);
        else if (across > 0.67) onSide(1);
    };
};
