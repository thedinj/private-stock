"use client";

import { useEffect, useRef } from "react";

import { popupShowing } from "@/lib/popupShowing";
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
 * The keys of everything that plays, looked up in the one table (§14 "Hotkeys"), so a key means
 * the same in the viewer, on a clip, in a reel, in the tasting and on the showcase. The only
 * listener a player may have: a test fails on another (`playersShare.test.ts`).
 *
 * Bound once; the handlers are read when a key arrives. A browser's own shortcut (Ctrl+F),
 * anything being typed, and a menu being walked with the arrows are let through.
 */

/**
 * Given the press, for a binding that covers several: which way to seek, which tenth. Answering
 * false says the press was not for it after all -- a space with no show to hold -- and leaves it
 * to the browser.
 */
type StageKeyHandler = (press: string, event: KeyboardEvent) => void | boolean;
export type StageKeyHandlers = Partial<Record<ViewerAction, StageKeyHandler>>;

/**
 * Escape with nothing else to leave: off the page (§14 "Hotkeys"). Declined in full screen, where
 * the browser takes the press to leave that; and while a menu, a list of suggestions or a dialog
 * is showing, which the press is closing.
 */
export const leavesPage =
    (leave: () => void): StageKeyHandler =>
    (_, event) => {
        if (event.defaultPrevented || document.fullscreenElement || popupShowing()) return false;

        leave();
    };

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

/** A menu's own keys: the arrows walk it and Space chooses. */
const inMenu = (target: EventTarget | null): boolean =>
    target instanceof Element && target.closest("[role='menu'], [role='listbox']") !== null;

export const useStageKeys = (
    mode: StageMode,
    handlers: StageKeyHandlers,
    /** False while something over the stage has the keyboard: a menu, the help. */
    enabled: boolean,
    /** A field's key, in a mode that answers them. */
    onField?: (field: ViewerField) => void | boolean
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
            if (event.metaKey || event.ctrlKey || event.altKey || inMenu(event.target)) return;

            const press = keyPress(event);
            const field = latestField.current ? fieldForPress(press, mode) : null;

            if (field) {
                // Not typed into the box it opens.
                if (event.repeat || latestField.current?.(field) !== false) event.preventDefault();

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

            if (event.repeat && !REPEATS.has(action)) event.preventDefault();
            else if (handler(press, event) !== false) event.preventDefault();
        };

        document.addEventListener("keydown", onKey);

        return () => document.removeEventListener("keydown", onKey);
    }, [mode]);
};
