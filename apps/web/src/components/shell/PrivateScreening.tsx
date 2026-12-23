"use client";

import { useEffect, useRef } from "react";
import { ActionIcon } from "@mantine/core";

import { ViewerKeyTip } from "@/components/KeyTip";
import { ProjectorGlyph } from "@/components/media/Glyph";
import { useScreening } from "@/lib/privateScreening";
import { isTypingTarget } from "@/lib/typingTarget";
import { keyPress } from "@/lib/viewerKeys";

/**
 * Private screening (§14h): the room's videos that fit the screen, freshly shuffled, opened at
 * the first one in the viewer, full screen. Exactly the Videos tab, Orientation › Fits screen,
 * Shuffle and Play › From the top, from anywhere in one press.
 *
 * In the header, beside search, and on `Shift+S` from any page of the shell -- the viewer
 * included, where it deals a new shuffle without leaving.
 */
export const PrivateScreening: React.FC<{
    /** False where a phone's header has no room for the button; the key still answers. */
    shown: boolean;
}> = ({ shown }) => {
    const screen = useScreening();

    // The latest `screen` for the listener, which is added once.
    const screenRef = useRef(screen);
    screenRef.current = screen;

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
            if (keyPress(event) !== "S") return;
            if (isTypingTarget(event.target)) return;
            // A dialogue has the page, as with `/` (HeaderSearch).
            if (document.querySelector('[aria-modal="true"]')) return;

            event.preventDefault();
            screenRef.current();
        };

        window.addEventListener("keydown", onKey);

        return () => window.removeEventListener("keydown", onKey);
    }, []);

    if (!shown) return null;

    return (
        <ViewerKeyTip action="screening" label="Private screening: shuffled videos, full screen">
            <ActionIcon
                variant="subtle"
                color="gray"
                size={44}
                aria-label="Private screening"
                onClick={screen}
            >
                <ProjectorGlyph size={20} />
            </ActionIcon>
        </ViewerKeyTip>
    );
};
