"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/**
 * Scrolls to the top so that it stays there.
 *
 * A page arriving behind a loading state is often no taller than the screen, so the browser has
 * already pulled the position to 0 and a plain `scrollTo` moves nothing. Chrome on Android then
 * treats the old position as still wanted, and returns to it as the content makes room: a list
 * left at 4419 opened a performer at the foot of their page (measured on a Pixel, 2026-12-24).
 * So the page is made tall for the length of this call, and moved off 0 and back, which is a
 * scroll the browser counts. Nothing is painted in between.
 */
const scrollToTop = (): void => {
    const { style } = document.body;
    const minHeight = style.minHeight;

    style.minHeight = "300vh";
    window.scrollTo({ top: 1, behavior: "instant" });
    window.scrollTo({ top: 0, behavior: "instant" });
    style.minHeight = minHeight;
};

/**
 * Every page arrived at by going forward starts at its top (§14).
 *
 * Next scrolls a new page to its top only if that top is off screen when the page *first
 * renders* — and most pages here first render a short loading state while their query runs. On
 * a phone that state can still be taller than the screen, so the browser kept the page part way
 * down, Next judged its top visible, and the page then loaded around wherever that was: opening
 * a performer from a long list, or an item from the home page, landed far down the page. It
 * became common once lists grew portraits (2026-10-08), because you are further down when you
 * tap.
 *
 * So it is said once here instead of left to that judgement. Back and Forward are left alone —
 * returning to where you were is exactly what they are for, and Next restores it — and so is a
 * change of query alone, which is a filter or a page of the same list, each with its own rule.
 */
export const ArrivalScroll: React.FC = () => {
    const pathname = usePathname();
    // Where Back or Forward last led, until a page is arrived at. The place rather than the time:
    // one that changed only the query, or closed an overlay (`useCloseOnBack`), moves no pathname,
    // and must not excuse the next real arrival, which is somewhere else.
    const poppedTo = useRef<string | null>(null);
    const first = useRef(true);

    useEffect(() => {
        const onPop = (): void => {
            poppedTo.current = window.location.pathname;
        };

        // Capture, to hear it before Next's own listener: the page can be on screen again before a
        // later listener runs, and the note would then be left for the next arrival.
        window.addEventListener("popstate", onPop, { capture: true });

        return () => window.removeEventListener("popstate", onPop, { capture: true });
    }, []);

    // Before paint, so the new page is never seen at the old place.
    useLayoutEffect(() => {
        if (first.current) {
            first.current = false;
            return;
        }

        const popped = poppedTo.current === pathname;

        poppedTo.current = null;

        if (!popped) scrollToTop();
    }, [pathname]);

    return null;
};
