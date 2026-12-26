"use client";

import {
    createTheme,
    mergeThemeOverrides,
    type MantineColorsTuple,
    type MantineThemeOverride,
} from "@mantine/core";

import type { DomainKind, MarkColor } from "@private-stock/core";

import touch from "@/components/touchTargets.module.scss";

/**
 * The wine-cellar theme — one source for the whole look (§14).
 *
 * Lacquer and gold: a warm black ground, gold as the accent, vermilion for emphasis. The rule
 * that keeps it from becoming kitsch: texture and warmth live in the chrome, never behind
 * the media. A thumbnail sits in a rack; it is not printed on wood.
 */

/**
 * Gold — the primary accent. Still called brass, because that is what every call site and
 * the whole of §14 call it; what the tuple holds is the gold trim on a black lacquered bar. It was
 * a pale champagne for part of a day (2026-12-23), and the whole room read as washed out.
 */
const brass: MantineColorsTuple = [
    "#fff8e6",
    "#fcf0d3",
    "#f8e6bd",
    "#f4cd74",
    "#efb83a",
    "#e2a826",
    "#cf9717",
    "#ae7c10",
    "#90660d",
    "#70500b",
];

/**
 * Oak — the text and its dimmer steps. The name is the call sites'; the colour is a
 * warm cream with gold in it. Neutral greys here are what made the champagne version look faded.
 */
const oak: MantineColorsTuple = [
    "#fbf4e6",
    "#efe1c6",
    "#dac7a3",
    "#c4ae88",
    "#ad9670",
    "#9a845f",
    "#8a7552",
    "#756243",
    "#645338",
    "#54452e",
];

/**
 * Oxblood — emphasis, ratings, destructive confirmation. In the cellar the name now holds the
 * red of red lacquer, warmer than the wax it was; the other rooms keep `wax`.
 */
const oxblood: MantineColorsTuple = [
    "#fff0ec",
    "#ffd9d1",
    "#ffb0a2",
    "#fb7f6c",
    "#f5503a",
    "#ec3a22",
    "#dc2e17",
    "#bd2310",
    "#a11c0c",
    "#831609",
];

/** The blue-leaning oxblood the cellar had first, and which the other rooms still use. */
const wax: MantineColorsTuple = [
    "#ffeaec",
    "#fcd4d7",
    "#f4a7ac",
    "#ec777e",
    "#e64f57",
    "#e3353f",
    "#e22732",
    "#c91a25",
    "#b31220",
    "#9d0419",
];

/**
 * Verdigris — the one cool colour in the room, and so the one that can say "ready" without
 * borrowing a traffic light's green. In the cellar it is jade, set into the lacquer. Rare by
 * design; see `diagReady`.
 */
const verdigris: MantineColorsTuple = [
    "#e8faf3",
    "#c5f1e0",
    "#98e4ca",
    "#6bd6b2",
    "#3fc79a",
    "#2fb389",
    "#279c77",
    "#1f7e60",
    "#1a684f",
    "#14513e",
];

/** Brass gone green: the cellar's first verdigris, and still the Parlour's. */
const patina: MantineColorsTuple = [
    "#eef7f4",
    "#d5ebe4",
    "#b7dacf",
    "#9ac9bb",
    "#7fb3a3",
    "#6fa393",
    "#629484",
    "#517c6e",
    "#446a5e",
    "#365549",
];

/**
 * Mantine's dark palette, warmed (§14).
 *
 * Every surface Mantine draws for itself in dark mode comes from this tuple: text (0), dimmed
 * (2), borders (4), the fill of inputs and default buttons (6), cards, papers and the shell
 * (7), segmented tracks (8). Left at Mantine's own, all of it was neutral grey -- #242424
 * cards, #2e2e2e buttons -- and on the pages that are mostly cards and controls the largest
 * objects on screen were the only cool things in a warm room. Overriding the tuple rather
 * than each component warms every one of them at once, including ones added later.
 *
 * Built from the same ground: 0-3 are the oak text shades, 7 sits between the ground and the
 * rack surface so a card reads as standing off the wall without competing with a tile, and 9
 * is the well.
 */
const dark: MantineColorsTuple = [
    "#f8ecd2",
    "#dac7a3",
    "#c4ae88",
    "#a08b69",
    "#433728",
    "#362c20",
    "#2a221a",
    "#201a14",
    "#17120e",
    "#080605",
];

/**
 * Slate: a chart hue and nothing else (§14i "At a glance"). The charts need a fourth colour that
 * is none of brass, verdigris or oxblood -- each of which already means something on the page --
 * and holds apart from them for colour-blind eyes; shade 4 was checked against the dark ground
 * with the others (2026-12-09). Not a UI colour: nothing but a chart mark uses it.
 */
const slate: MantineColorsTuple = [
    "#eef1fc",
    "#d9dff7",
    "#b4c0ef",
    "#8ea0e7",
    "#6f86e0",
    "#5a72d6",
    "#4a62c4",
    "#3d52a8",
    "#32448b",
    "#26346b",
];

/**
 * The smallest a control is drawn on a phone, in px: the touch-target floor CLAUDE.md sets.
 * Icon-only actions use it as their square, so a row of them is one width apiece.
 */
export const TOUCH_TARGET = 44;

/**
 * How a menu opens (§14 "The menu"): a pointer to what opened it, and a short rise into place.
 * Every `Menu` has it from the theme below; a `Popover` that is a menu in all but name spreads it.
 * Not a default for `Popover` itself, which every select and suggestion list is drawn with.
 * Under reduced motion the stylesheet's rule takes the movement out.
 */
export const MENU_POPOVER = {
    withinPortal: true,
    shadow: "md",
    withArrow: true,
    arrowSize: 11,
    arrowPosition: "center",
    transitionProps: {
        transition: {
            in: { opacity: 1, transform: "translateY(0)" },
            out: { opacity: 0, transform: "translateY(7px)" },
            transitionProperty: "opacity, transform",
        },
        duration: 180,
        exitDuration: 90,
    },
} as const;

/**
 * What an account's mark can be colored (§12c "Your mark"). Fixed, not the room's: a mark is the
 * same wherever its owner is. All light enough to read on their own faint disc in every room.
 */
export const MARK_COLORS: Record<MarkColor, string> = {
    gold: "#efb83a",
    cream: "#f1e3c8",
    copper: "#dd8a56",
    rose: "#f08fb0",
    plum: "#bd90e4",
    slate: "#8795ea",
    sky: "#6fb7e8",
    jade: "#3fc79a",
    moss: "#a9b95a",
};

export const theme = createTheme({
    primaryColor: "brass",
    primaryShade: { light: 6, dark: 4 },
    colors: { brass, oak, oxblood, verdigris, slate, dark },

    // Early German sign lettering for display, a plain even sans for the interface (§14).
    //
    // Both arrive as CSS variables from `next/font` in the root layout, named for their role
    // rather than for the face. Naming the families directly here is what the theme did for
    // its first year, and neither font was ever loaded -- so every heading rendered in
    // Georgia and nobody noticed, because a fallback stack fails silently by design.
    //
    // **Headings are 400 because the display face has only 400.** Anything heavier is synthesised
    // by the browser, which thickens Federo's fine joins unevenly. Hierarchy comes from size and
    // colour instead. The interface face is variable, so any `fw` asked of it is real.
    fontFamily:
        "var(--font-ui), -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",

    /**
     * A scale with drama at the top, rather than six sizes a tenth apart.
     *
     * Mantine's own headings run 34 / 26 / 22 / 18 / 17 / 15 — barely more than a percentage
     * apart at the bottom and a flat 1.3 at the top, which is a hierarchy nobody can see at a
     * glance. **The display face has one weight**, so every step of the hierarchy has to be
     * carried by size and colour; a scale that steps by a tenth cannot carry it.
     *
     * h1 is the page plate and nothing else uses it. It is fluid because it is the one place
     * in the app where a heading is supposed to be an event; everything below it is fixed
     * `rem`, because fluid type in a dense product UI makes the same row a different size on
     * two machines.
     */
    headings: {
        fontFamily: "var(--font-display), Optima, Candara, sans-serif",
        fontWeight: "400",
        sizes: {
            h1: { fontSize: "clamp(2.375rem, 1.55rem + 3.3vw, 3.75rem)", lineHeight: "1.04" },
            h2: { fontSize: "clamp(1.75rem, 1.4rem + 1.4vw, 2.375rem)", lineHeight: "1.1" },
            h3: { fontSize: "1.625rem", lineHeight: "1.2" },
            h4: { fontSize: "1.25rem", lineHeight: "1.3" },
            h5: { fontSize: "1rem", lineHeight: "1.4" },
            h6: { fontSize: "0.875rem", lineHeight: "1.45" },
        },
    },

    defaultRadius: "sm",

    // Filled surfaces pick their own label colour by luminance.
    //
    // Brass is a light accent: at `primaryShade.dark = 4` a filled badge or button is
    // #efb83a, and Mantine's default white label on it is genuinely hard to read at 10-14px.
    // Set here rather than overridden per component so nothing new has to remember it.
    autoContrast: true,

    other: {
        // Candle-warm glow on hover instead of a blue focus ring.
        // Body text on a warm panel -- the details drawer's values -- a step warmer than oak-1.
        textWarm: "#f3e6ca",
        /**
         * The accent and the lit edge as bare RGB triples, for the stylesheets that need them at
         * an opacity of their own (`rgba(var(--ps-accent-rgb), 0.45)`). They were literal
         * colours in a dozen modules, which every room but this one would
         * have had to fight (§21).
         */
        accentRgb: "239, 184, 58",
        edgeRgb: "248, 232, 200",
        // The dark a caption is seated on over a picture, at an opacity of its own.
        scrimRgb: "13, 11, 9",
        hoverGlow: "0 0 0 1px rgba(239, 184, 58, 0.45), 0 4px 24px -6px rgba(239, 184, 58, 0.35)",
        // The showcase tile playing with sound (§14f): a solid brass ring and a wide halo, so
        // the one tile speaking can be found at a glance across the wall.
        // The dark drop beneath is what lifts it off the wall; the brass is what names it.
        voiceGlow:
            "0 0 0 3px rgba(239, 184, 58, 0.95), 0 0 48px 8px rgba(239, 184, 58, 0.45), 0 24px 48px -10px rgba(0, 0, 0, 0.85)",
        voiceGlowSoft:
            "0 0 0 3px rgba(239, 184, 58, 0.8), 0 0 32px 4px rgba(239, 184, 58, 0.3), 0 24px 48px -10px rgba(0, 0, 0, 0.85)",
        // Hairline brass edge plus inset shadow: tiles read as bottles in a rack. The lit
        // top edge does the lifting, so it is the half worth spending on.
        rackEdge: "inset 0 1px 0 rgba(248, 232, 200, 0.16), inset 0 -1px 0 rgba(0, 0, 0, 0.55)",
        /**
         * The wine rack the cellar's PIN is entered on (§21 "Getting into the cellar"). Real
         * furniture rather than the chrome's rack metaphor, so it has its own wood, glass, foil and
         * paper. Set here only: the rack is the cellar's wherever it appears, so the other rooms'
         * themes inherit it rather than restyle it.
         */
        // The rack and its bottles are pictures (`public/cellar/`); what is left here is the
        // ink on their paper tags, the string they hang from, and the seal's wax.
        rackTagInk: "#3a2a1a",
        rackString: "rgba(214, 196, 160, 0.45)",
        rackWax: "#8e0f1c",
        rackWaxLight: "#b5202f",
        rackWaxDeep: "#4d0610",
        // The lever's brass, fixed: `brass` is the accent, and another room's accent is not brass.
        rackBrass: "#e4b955",
        rackBrassLight: "#efd9a3",
        rackBrassDeep: "#835e14",
        /**
         * The crown on an honored heart (§6 "Honors"). Fixed for the rack's reason: `brass` is the
         * room's accent, ember or neon elsewhere, and honors are gold in every room.
         */
        honorGold: "#efb83a",
        /**
         * The light at the foot of the stair on the switcher's plan of the house (§21 "Going from
         * room to room"), as an RGB triple. Candlelight from below, and the same in every room:
         * it is the one hint that anything is down there, so it must not change with the room
         * you are standing in.
         */
        stairLightRgb: "255, 190, 112",
        /**
         * Three planes, far enough apart to be three.
         *
         * They used to be #17120f, #211a15 and #120e0b — a ground and a surface five points
         * apart, which at candlelight is one flat brown field with borders drawn on it. The
         * rack is furniture: a shelf stands off the wall and a bottle sits back into the
         * shelf, and the eye should get that before it finds a single hairline.
         */
        groundDark: "#0d0b09",
        surfaceDark: "#201a14",
        // The well a thumbnail sits in -- darker than the ground, so media reads as set into
        // the page rather than laid on it.
        wellDark: "#080605",
        // Warm hairlines instead of grey dividers. The fading one is for section rules: a
        // line that travels and gives out reads as a flourish rather than a table border.
        hairline: "rgba(248, 232, 200, 0.10)",
        hairlineStrong: "rgba(248, 232, 200, 0.20)",
        hairlineFade:
            "linear-gradient(90deg, rgba(239, 184, 58, 0.42) 0%, rgba(239, 184, 58, 0.10) 38%, rgba(239, 184, 58, 0) 100%)",
        /**
         * The rule under a page title — the app's letterhead.
         *
         * Brass at nearly full strength where it starts, gone by two thirds. The quiet
         * `hairlineFade` is for dividing things that are alike; this one is for announcing
         * where you are, and there is exactly one of them per screen. An accent works because
         * it is rare (§14).
         */
        plateRule:
            "linear-gradient(90deg, rgba(239, 184, 58, 0.92) 0%, rgba(239, 184, 58, 0.34) 30%, rgba(239, 184, 58, 0) 72%)",
        /**
         * The warming overlay's four states (§8b, "Seeing it work"). An instrument, not
         * decoration, so it is allowed the plain traffic-light reading the rest of the cellar
         * avoids. Muted enough to sit on a film without shouting over it.
         */
        diagReady: verdigris[4],
        diagPending: "#d9a441",
        diagOff: "#8c8279",
        diagMiss: "#d8695a",
        diagPanel: "rgba(8, 6, 5, 0.86)",
    },

    components: {
        /**
         * The browser's own suggestions are off for every text field unless the field asks.
         *
         * Almost every field here names something -- a clip, a reel, a tag, a playlist, a saved
         * view -- and the browser's memory of what was typed into a field of that name offers
         * other clips' titles under this one, and on a shared tablet shows the last person's.
         * The fields where it helps -- sign-in, email, passwords, display name -- say so
         * themselves (`autoComplete="username"` and the like), and an explicit prop wins over
         * these defaults.
         */
        TextInput: { defaultProps: { autoComplete: "off" } },
        Textarea: { defaultProps: { autoComplete: "off" } },
        Autocomplete: { defaultProps: { autoComplete: "off" } },
        /**
         * A pasted list becomes one chip per line or cell, not one long chip. Mantine splits a
         * paste on these characters only (default: comma). `\r` and `\n` separately cover all
         * three line endings -- the empty piece between `\r\n` is dropped. Typing is unaffected:
         * a key is matched by `event.key`, which is "Enter" or "Tab", never the character.
         */
        TagsInput: { defaultProps: { autoComplete: "off", splitChars: [",", "\r", "\n", "\t"] } },
        NumberInput: { defaultProps: { autoComplete: "off" } },
        /**
         * Panels over the page wear the page's surface, not Mantine's neutral grey.
         *
         * `--mantine-color-body` is a cool #242424, and a Drawer or Modal in it was the one grey
         * object in a warm room. The header is given the same surface explicitly because it is
         * sticky: a sticky bar without a background lets the content scrolling under it show
         * through, which is what the viewer's Details panel did. The hairline under it says
         * where the fixed part ends.
         */
        Drawer: {
            styles: {
                content: { backgroundColor: "var(--ps-surface)" },
                header: {
                    backgroundColor: "var(--ps-surface)",
                    borderBottom: "1px solid var(--ps-hairline)",
                },
            },
        },
        Modal: {
            styles: {
                content: { backgroundColor: "var(--ps-surface)" },
                header: { backgroundColor: "var(--ps-surface)" },
            },
        },
        Menu: { defaultProps: MENU_POPOVER },
        // Mantine's small controls, a thumb's worth on touch and their own size under a mouse.
        CloseButton: { classNames: { root: touch.close } },
        PasswordInput: { classNames: { visibilityToggle: touch.icon } },
        Pagination: { classNames: { root: touch.pages, control: touch.page } },
        Card: {
            defaultProps: {
                radius: "sm",
                withBorder: true,
            },
        },
        Badge: {
            defaultProps: {
                radius: "sm",
                variant: "light",
            },
        },
        // Mantine stands an Indicator at z-index 200, above AppShell's 100, so the count on
        // the phone's Filters button showed through the nav as it slid over the page. It
        // only has to clear the control it is pinned to. Set here so the next one added is
        // right too.
        Indicator: {
            defaultProps: {
                zIndex: 1,
            },
        },
        Rating: {
            defaultProps: {
                color: "brass",
            },
        },
        // A SegmentedControl stands 3.7px taller than the inputs and buttons beside it
        // (39.7 against 36.0), because it wraps its labels in 4px of its own padding. Its
        // `size` is already `sm`, so the fix is the height rather than the size token:
        // 2.25rem is what Mantine gives a `sm` input, and matching it lines a toolbar up
        // top and bottom. Set here so the next one added is right too.
        SegmentedControl: {
            defaultProps: {
                size: "sm",
            },
            styles: {
                root: { height: "2.25rem" },
                label: { display: "flex", alignItems: "center" },
            },
        },
        // NavLink computes `border-radius: 0`, does not read `defaultRadius`, and has no
        // `radius` prop to pass -- so the nav was the only square-cornered surface in an app
        // where cards, buttons, badges, inputs, tiles and the drawer are all 4px. It has to
        // be said as a style.
        NavLink: {
            styles: {
                root: { borderRadius: "var(--mantine-radius-sm)" },
            },
        },
    },
});

/**
 * The Parlour: Hearth (§21 "A look per room").
 *
 * Dark wool and ember: charcoal rather than oak, an ember orange where the cellar has gilt, and
 * a low glow rising from the bottom of every picture as if the room were lit by the fire. The
 * accent keeps the name `brass` because a hundred call sites say `c="brass"`; what the tuple
 * holds is the room's, and so is everything those call sites draw.
 */
const ember: MantineColorsTuple = [
    "#fff1e8",
    "#fddcc8",
    "#f9bb95",
    "#f2995f",
    "#e0703a",
    "#d1612c",
    "#bb5424",
    "#9c441c",
    "#7f3716",
    "#632a10",
];

const wool: MantineColorsTuple = [
    "#f4ece4",
    "#e4d6ca",
    "#cdbcae",
    "#b3a193",
    "#a8968a",
    "#8f7e72",
    "#7a6a5f",
    "#66574d",
    "#54473e",
    "#433830",
];

const hearthDark: MantineColorsTuple = [
    "#efe2d6",
    "#cdbcae",
    "#b3a193",
    "#968579",
    "#3b322c",
    "#302823",
    "#241e1a",
    "#1d1815",
    "#171311",
    "#0d0b0a",
];

const hearth: MantineThemeOverride = {
    colors: { brass: ember, oak: wool, dark: hearthDark, oxblood: wax, verdigris: patina },
    other: {
        textWarm: "#ecdfd3",
        accentRgb: "224, 112, 58",
        edgeRgb: "239, 226, 214",
        scrimRgb: "20, 16, 13",
        hoverGlow: "0 0 0 1px rgba(224, 112, 58, 0.5), 0 4px 24px -6px rgba(224, 112, 58, 0.4)",
        voiceGlow:
            "0 0 0 3px rgba(224, 112, 58, 0.95), 0 0 48px 8px rgba(224, 112, 58, 0.45), 0 24px 48px -10px rgba(0, 0, 0, 0.85)",
        voiceGlowSoft:
            "0 0 0 3px rgba(224, 112, 58, 0.8), 0 0 32px 4px rgba(224, 112, 58, 0.3), 0 24px 48px -10px rgba(0, 0, 0, 0.85)",
        rackEdge: "inset 0 1px 0 rgba(239, 226, 214, 0.12), inset 0 -1px 0 rgba(0, 0, 0, 0.6)",
        groundDark: "#141110",
        surfaceDark: "#221c19",
        wellDark: "#0d0b0a",
        hairline: "rgba(239, 226, 214, 0.10)",
        hairlineStrong: "rgba(239, 226, 214, 0.20)",
        hairlineFade:
            "linear-gradient(90deg, rgba(224, 112, 58, 0.42) 0%, rgba(224, 112, 58, 0.10) 38%, rgba(224, 112, 58, 0) 100%)",
        plateRule:
            "linear-gradient(90deg, rgba(224, 112, 58, 0.92) 0%, rgba(224, 112, 58, 0.34) 30%, rgba(224, 112, 58, 0) 72%)",
        diagReady: patina[4],
        diagPanel: "rgba(13, 11, 10, 0.86)",
    },
};

/**
 * The Game Room: Arcade Cabinet (§21 "A look per room").
 *
 * A CRT in a dark arcade: violet-black, magenta where the cellar has gilt and cyan where it has
 * verdigris, so "ready" is still the one cool colour. Scanlines run over the whole screen,
 * media included — the one room where §14's rule that texture stays out of the picture is set
 * aside on purpose, because the screen *is* the furniture here (globals.scss).
 */
const neon: MantineColorsTuple = [
    "#ffe8f6",
    "#ffc9ea",
    "#ff9bd6",
    "#ff6cc3",
    "#ff3fb4",
    "#f02aa3",
    "#d61b8f",
    "#b01275",
    "#8c0c5d",
    "#690646",
];

const phosphor: MantineColorsTuple = [
    "#e3fcff",
    "#bdf6ff",
    "#8ff0ff",
    "#5fe9ff",
    "#29e3ff",
    "#14cbe6",
    "#0aa9c2",
    "#07879b",
    "#056676",
    "#034853",
];

const dusk: MantineColorsTuple = [
    "#efedff",
    "#d6d2f5",
    "#b4aee0",
    "#9a94cc",
    "#8b86b8",
    "#746fa0",
    "#5f5a88",
    "#4b476f",
    "#393559",
    "#282542",
];

const arcadeDark: MantineColorsTuple = [
    "#e9e6ff",
    "#c4bfe6",
    "#9a94cc",
    "#7d78ad",
    "#2d2850",
    "#241f42",
    "#191530",
    "#130f26",
    "#0c0a18",
    "#07060d",
];

const arcade: MantineThemeOverride = {
    colors: { brass: neon, verdigris: phosphor, oak: dusk, dark: arcadeDark, oxblood: wax },
    // Chakra Petch has real weights; the cellar's display face had only 400.
    headings: { fontWeight: "600" },
    other: {
        textWarm: "#e4e0ff",
        accentRgb: "255, 63, 180",
        edgeRgb: "41, 227, 255",
        scrimRgb: "20, 16, 13",
        hoverGlow: "0 0 0 1px rgba(41, 227, 255, 0.7), 0 0 22px -2px rgba(41, 227, 255, 0.55)",
        voiceGlow:
            "0 0 0 3px rgba(255, 63, 180, 0.95), 0 0 48px 8px rgba(255, 63, 180, 0.5), 0 24px 48px -10px rgba(0, 0, 0, 0.9)",
        voiceGlowSoft:
            "0 0 0 3px rgba(255, 63, 180, 0.8), 0 0 32px 4px rgba(255, 63, 180, 0.35), 0 24px 48px -10px rgba(0, 0, 0, 0.9)",
        rackEdge: "inset 0 1px 0 rgba(41, 227, 255, 0.14), inset 0 -1px 0 rgba(0, 0, 0, 0.7)",
        groundDark: "#07060d",
        surfaceDark: "#141128",
        wellDark: "#0c0a18",
        hairline: "rgba(139, 134, 184, 0.16)",
        hairlineStrong: "rgba(139, 134, 184, 0.30)",
        hairlineFade:
            "linear-gradient(90deg, rgba(41, 227, 255, 0.5) 0%, rgba(41, 227, 255, 0.12) 38%, rgba(41, 227, 255, 0) 100%)",
        plateRule:
            "linear-gradient(90deg, rgba(255, 63, 180, 0.95) 0%, rgba(41, 227, 255, 0.45) 34%, rgba(41, 227, 255, 0) 72%)",
        diagReady: phosphor[4],
        diagPanel: "rgba(7, 6, 13, 0.88)",
    },
};

/**
 * Each room's theme (§21). The cellar's is the base and the others override it, so a component
 * default, a heading scale or a radius set above applies in every room unless one says
 * otherwise. Faces are swapped in CSS rather than here (globals.scss `data-domain`), because
 * they arrive as variables from `next/font` and the theme already names the variables.
 */
export const roomThemes: Record<DomainKind, typeof theme> = {
    cellar: theme,
    family: mergeThemeOverrides(theme, hearth),
    games: mergeThemeOverrides(theme, arcade),
};
