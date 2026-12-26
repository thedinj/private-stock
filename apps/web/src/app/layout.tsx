// Mantine's stylesheet in its own cascade layer, so every unlayered rule of ours beats it
// whatever order the two arrive in. Next does not keep that order: the production build put
// globals.scss before Mantine and dev puts it after, so the same tie went opposite ways in the
// two -- stars sat 13px high on a phone, the ground was Mantine's grey-brown rather than ours,
// and nothing in development showed it.
import "@mantine/core/styles.layer.css";
// The date picker's calendar (`DateFilter`), in the same layer and for the same reason.
import "@mantine/dates/styles.layer.css";
import "./globals.scss";

import { ColorSchemeScript, mantineHtmlProps } from "@mantine/core";
import type { Metadata, Viewport } from "next";
import {
    Chakra_Petch,
    Federo,
    Homemade_Apple,
    Libre_Caslon_Display,
    Press_Start_2P,
    Reenie_Beanie,
    Sofia_Sans,
    Source_Sans_3,
} from "next/font/google";

import { Providers } from "./providers";

/**
 * The cellar's hands (§14).
 *
 * Loaded here rather than from a stylesheet link because `next/font` fetches them at build
 * time and serves them from our own origin: a NAS with no outbound internet still gets its
 * fonts, and there is no third-party request on every page load.
 *
 * The variables are named for the **role**, not the face. They used to be `--font-inter` and
 * `--font-bitter`, which meant that changing either one left a variable lying about what it
 * held — and a theme that names a typeface it no longer loads is how this app spent its first
 * year rendering every heading in Georgia without anyone noticing.
 */

/**
 * Display: Federo.
 *
 * Jakob Erbar's Feder-Grotesk of 1909, redrawn: thin, exact sign lettering, as over the door of
 * a hotel bar. It sets every heading, the page plate's title included.
 *
 * **It ships one weight, and that is a constraint the theme has to respect** rather than paper
 * over: asking for 600 gets a synthetic bold, which smears its fine joins.
 */
const display = Federo({
    subsets: ["latin"],
    weight: ["400"],
    variable: "--font-display",
    display: "swap",
});

/**
 * Interface: Sofia Sans.
 *
 * Even and plain beside a display face with a lot of manner, with clear figures for durations
 * and sizes. Loaded as the variable font, so every weight the code asks for is real.
 */
const ui = Sofia_Sans({
    subsets: ["latin"],
    style: ["normal", "italic"],
    variable: "--font-ui",
    display: "swap",
});

/**
 * The hand: Reenie Beanie, for what the household wrote and nothing the app says.
 *
 * A note is somebody's own words, so it is set in somebody's handwriting, and the
 * distinction is the point: the app's voice is typeset, a person's is written. Only the
 * private note uses it -- a field you write in, read back by the one person who wrote it.
 */
const hand = Reenie_Beanie({
    subsets: ["latin"],
    weight: ["400"],
    variable: "--font-hand",
    display: "swap",
});

/** The hand in the other rooms, which the cellar had first. Swapped in like their other faces. */
const upstairsHand = Homemade_Apple({
    subsets: ["latin"],
    weight: ["400"],
    variable: "--font-upstairs-hand",
    preload: false,
});

/**
 * The other rooms' faces (§21 "A look per room"). Not preloaded: a page in the cellar should not
 * fetch the arcade's pixel face, and each room's own faces are swapped in by `data-domain` in
 * globals.scss before anything behind sign-in is drawn.
 */
const hearthDisplay = Libre_Caslon_Display({
    subsets: ["latin"],
    weight: ["400"],
    variable: "--font-hearth-display",
    preload: false,
});

const hearthUi = Source_Sans_3({
    subsets: ["latin"],
    variable: "--font-hearth-ui",
    preload: false,
});

const arcadeUi = Chakra_Petch({
    subsets: ["latin"],
    weight: ["400", "500", "600", "700"],
    variable: "--font-arcade-ui",
    preload: false,
});

/** The room's name and nothing else: a pixel face is a sign, not something to read. */
const arcadePixel = Press_Start_2P({
    subsets: ["latin"],
    weight: ["400"],
    variable: "--font-arcade-pixel",
    preload: false,
});

export const metadata: Metadata = {
    title: "private-stock",
    description: "Self-hosted media cataloger",
    /**
     * Installed on iOS, run without Safari's bars. `black-translucent` lets the page draw under
     * the status bar, which the shell already allows for: every edge pays its safe-area inset
     * (`--ps-safe-*` in globals.scss). The manifest says the rest (`manifest.ts`).
     */
    appleWebApp: {
        capable: true,
        title: "private-stock",
        statusBarStyle: "black-translucent",
    },
};

/**
 * `viewportFit` and the width settings matter from phase 1, not later: the UI is responsive
 * from the start (§14), and a missing viewport tag is the difference between a phone layout
 * and a zoomed-out desktop one.
 */
export const viewport: Viewport = {
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
    themeColor: "#0d0b09",
    /**
     * The on-screen keyboard shrinks the page rather than covering it (Android Chrome; Safari
     * ignores this and is handled where it matters, in `TagNameInput`). Over the page, the
     * keyboard hid a focused box near the bottom, and a dropdown placed below it -- every tag
     * box's suggestions -- was positioned against a viewport that no longer showed it.
     */
    interactiveWidget: "resizes-content",
};

const RootLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <html
        lang="en"
        className={[display, ui, hand, upstairsHand, hearthDisplay, hearthUi, arcadeUi, arcadePixel]
            .map((face) => face.variable)
            .join(" ")}
        // Federo under a name no room redefines: an account's mark is lettered the same in all of
        // them (§12c "Your mark"), and `--font-display` is each room's own.
        style={{ ["--font-mark" as string]: display.style.fontFamily }}
        {...mantineHtmlProps}
    >
        <head>
            <ColorSchemeScript forceColorScheme="dark" />
        </head>
        <body>
            <Providers>{children}</Providers>
        </body>
    </html>
);

export default RootLayout;
