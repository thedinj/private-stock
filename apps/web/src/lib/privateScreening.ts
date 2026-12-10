"use client";

import { useEffect, useRef } from "react";

import { DEFAULT_VIEW, newShuffleSeed, parseView, SCREENING_PARAM } from "@/lib/libraryQuery";
import { setAddress, usePlayFromTop } from "@/lib/playFromTop";
import { pictureFits } from "@/lib/screenFit";
import { useScreen } from "@/lib/useScreen";
import { enterPlayerFullscreen } from "@/lib/usePlayerFullscreen";

/**
 * Private screening (§14h): the room's videos that fit the screen, freshly shuffled, opened at
 * the first one in the viewer, full screen. Exactly the Videos tab, Orientation › Fits screen,
 * Shuffle and Play › From the top.
 */

/** One deal at a time across the header and the viewer: a press while one is on its way is it. */
let dealing = false;

/** Deal a screening. */
export const useScreening = (): (() => void) => {
    const playFromTop = usePlayFromTop();

    return () => {
        if (dealing) return;
        dealing = true;

        // Asked for first, inside the press: by the time the page arrives the gesture is gone.
        const undo = enterPlayerFullscreen();

        playFromTop(
            {
                ...DEFAULT_VIEW,
                kind: "video",
                mode: "grid",
                // Unseen first (§14j): a screening is the press for "put something on", and
                // the library's backlog is what most needs putting on.
                sort: "fresh",
                seed: newShuffleSeed(),
                orientation: "fits",
            },
            false,
            true
        )
            .then((opened) => {
                if (!opened) undo();
            })
            .catch(() => undo())
            .finally(() => {
                dealing = false;
            });
    };
};

interface FitsInput {
    /** The address of the set behind the viewer. */
    returnTo: string | null;
    /** The video on screen, once it has loaded; null for a still or while it loads. */
    item: { id: string; width: number | null; height: number | null } | null;
    /** Put the item on screen before the top of the set, without leaving it. */
    carry: (href: string, itemId: string) => void;
}

/**
 * The viewer's side of "Fits screen" when the screen is turned (§14h, "Turning the screen").
 *
 * The set behind the viewer follows the screen by itself -- its request is built for the screen
 * as held (`viewToRequestParams`) -- so a turn makes it a different set, which the item on
 * screen may not be in. A video that suits the turned screen plays on, carried before the new
 * set's top, so Next is that set's first item. A video the wrong way up for it is moved on from,
 * to that first item: that is what turning the screen asked for.
 */
export const useFitsFollowsScreen = ({ returnTo, item, carry }: FitsInput): void => {
    const screen = useScreen();
    const playFromTop = usePlayFromTop();

    const latest = useRef({ returnTo, item, carry, playFromTop });
    latest.current = { returnTo, item, carry, playFromTop };

    const seen = useRef(screen);

    useEffect(() => {
        if (seen.current === screen) return;
        seen.current = screen;

        const { returnTo: href, item: playing, carry: put, playFromTop: play } = latest.current;

        if (!href || !playing) return;

        const query = new URLSearchParams(href.split("?")[1] ?? "");
        const view = parseView(query);

        if (view.orientation !== "fits") return;

        const screening = query.has(SCREENING_PARAM);

        if (pictureFits(playing, screen)) {
            put(setAddress(view, screening), playing.id);
        } else {
            void play(view, false, screening);
        }
    }, [screen]);
};
