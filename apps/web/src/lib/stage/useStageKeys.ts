"use client";

import { useEffect, useRef } from "react";

import { isTypingTarget } from "@/lib/typingTarget";
import {
    fieldForPress,
    keyPress,
    stageAction,
    type StageMode,
    type ViewerAction,
    type ViewerField,
} from "@/lib/viewerKeys";

/**
 * The keys of a stage outside the viewer -- the tasting and the showcase -- looked up in the one
 * table (§14 "Hotkeys"), so a key means there what it means in the viewer.
 *
 * Bound once; the handlers are read when a key arrives. A browser's own shortcut
 * (Ctrl+F) and anything being typed are let through.
 */

/** Given the press, for a binding that covers several: which way to seek, which tenth. */
type StageKeyHandlers = Partial<Record<ViewerAction, (press: string) => void>>;

/** What a held-down key may do again and again. Anything else is done once per press. */
const REPEATS: ReadonlySet<ViewerAction> = new Set([
    "seek",
    "jump",
    "frame",
    "speed",
    "scroll",
    "next",
    "previous",
]);

export const useStageKeys = (
    mode: StageMode,
    handlers: StageKeyHandlers,
    /** False while something over the stage has the keyboard: a menu, the help. */
    enabled: boolean,
    /** A field's key, in a mode that answers them. */
    onField?: (field: ViewerField) => void
): void => {
    const latest = useRef(handlers);
    const latestField = useRef(onField);
    const listening = useRef(false);

    latest.current = handlers;
    latestField.current = onField;

    /**
     * Off at once, and back on only after the key that closed whatever was open: the Escape that
     * closes the help re-renders before it gets here, and would close the stage as well.
     */
    useEffect(() => {
        if (!enabled) return;

        const timer = window.setTimeout(() => {
            listening.current = true;
        }, 0);

        return () => {
            window.clearTimeout(timer);
            listening.current = false;
        };
    }, [enabled]);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (!listening.current || isTypingTarget(event.target)) return;
            if (event.metaKey || event.ctrlKey || event.altKey) return;

            const press = keyPress(event);
            const field = latestField.current ? fieldForPress(press, mode) : null;

            if (field) {
                // Not typed into the box it opens.
                event.preventDefault();
                if (!event.repeat) latestField.current?.(field);

                return;
            }

            const action = stageAction(mode, press);
            const handler = action ? latest.current[action] : undefined;

            if (!action || !handler) return;

            // Enter presses the button, or follows the link, that has the focus.
            if (
                press === "Enter" &&
                event.target instanceof Element &&
                event.target.closest("a, button")
            ) {
                return;
            }

            event.preventDefault();

            if (!event.repeat || REPEATS.has(action)) handler(press);
        };

        document.addEventListener("keydown", onKey);

        return () => document.removeEventListener("keydown", onKey);
    }, [mode]);
};
