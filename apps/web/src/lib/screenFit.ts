/**
 * Which way up the screen is held, for the Orientation filter's "Fits screen" (§14e, §14h).
 *
 * The address says "fits the screen", not a direction, so a set opened on a phone held upright
 * and then turned is the other set without anyone editing the filter. The direction is read here
 * when a request is built (`viewToRequestParams`), and `useScreen` is how a page that builds
 * one hears the screen turn.
 */

/** Which way up a screen is. A square picture fits both. */
export type ScreenFit = "landscape" | "portrait";

const PORTRAIT = "(orientation: portrait)";

/**
 * How long the screen has to stay turned before the sets follow it. Long enough for a tablet on
 * a lap to wobble through the other way and back, and for the browser's own rotation to finish;
 * short enough to feel like an answer to the turn.
 */
const SETTLE_MS = 700;

/** A square window reads as portrait, as CSS reads it. */
const windowFit = (): ScreenFit => (window.matchMedia(PORTRAIT).matches ? "portrait" : "landscape");

/** The settled answer; null until first asked, so it is read in a browser, never at import. */
let settled: ScreenFit | null = null;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;

const onTurn = () => {
    if (timer !== null) clearTimeout(timer);

    timer = setTimeout(() => {
        timer = null;

        const now = windowFit();

        if (now === settled) return;

        settled = now;
        for (const listener of listeners) listener();
    }, SETTLE_MS);
};

/**
 * The screen as last settled. Off the browser -- a server render -- it is landscape: no request
 * is built there, and the first one in the browser reads the window.
 */
export const currentScreen = (): ScreenFit => {
    if (typeof window === "undefined") return "landscape";
    if (settled === null) {
        settled = windowFit();
        window.matchMedia(PORTRAIT).addEventListener("change", onTurn);
    }

    return settled;
};

/** Hear each settled turn (`useScreen`). */
export const subscribeScreen = (listener: () => void): (() => void) => {
    currentScreen();
    listeners.add(listener);

    return () => listeners.delete(listener);
};

/**
 * Whether a picture fills a screen held this way up: the same way up, or square -- the rule the
 * server's `fits` filter applies. A picture whose size is not known yet is given the benefit:
 * stopping a video over a doubt would be worse than a strip between bars.
 */
export const pictureFits = (
    picture: { width: number | null; height: number | null },
    screen: ScreenFit
): boolean => {
    const { width, height } = picture;

    if (!width || !height || width === height) return true;

    return width > height === (screen === "landscape");
};
