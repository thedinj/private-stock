"use client";

import { useCallback, useEffect, useState } from "react";

import type { Moment } from "@/lib/api/matches";
import type { Carried } from "@/lib/returnTo";
import type { LeapFrom } from "@/lib/useLeaps";

/** A run of leaps, as far as it has got (`useLeaps`). */
export interface LeapRun {
    /** The moments leaped from, oldest first: what Back goes through. */
    trail: Moment[];
    /** Every item seen, which it does not go to again. */
    visited: Set<string>;
    /** The item it last put on screen: any other arriving ends it. */
    showing: string;
    /** Whose pose matched there, for the next leap to go on from the same person. */
    who: string | null;
    /** The frame come from, until it has been shown. */
    from: LeapFrom | null;
    /** What another press soon after landing tries again for. */
    again: { origin: Moment; until: number } | null;
    /** How the item it began on stood in its set. */
    home: Carried | null;
}

/**
 * What Find and Leap keep while you are in the viewer (§5e "Find and leap").
 *
 * Out here because the page is built again for every item (§14b): held in it, the tray would close
 * and the way back would be forgotten at the first leap. In memory only, so a reload starts afresh.
 */
export const findVisit: {
    pin: Moment | null;
    /** How far down its matches the tray was, for the same grid under the next item. */
    scrolled: number;
    run: LeapRun | null;
} = { pin: null, scrolled: 0, run: null };

/** The frame the Find tray is about, null while it is closed; gone on leaving the viewer. */
export const usePinnedFrame = (): [Moment | null, (pin: Moment | null) => void] => {
    const [pin, setPin] = useState(findVisit.pin);

    useEffect(
        () => () => {
            if (window.location.pathname.startsWith("/media/")) return;

            findVisit.pin = null;
            findVisit.run = null;
        },
        []
    );

    const pinFrame = useCallback((next: Moment | null) => {
        findVisit.pin = next;
        findVisit.scrolled = 0;
        setPin(next);
    }, []);

    return [pin, pinFrame];
};
