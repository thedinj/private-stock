"use client";

import { useLayoutEffect, useState } from "react";
import { MantineProvider, type CSSVariablesResolver } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { DEFAULT_DOMAIN, type DomainKind } from "@private-stock/core";

import { WarmingHud } from "@/components/debug/WarmingHud";
import { ActivityBeacon } from "@/components/shell/ActivityBeacon";
import { CandleLight } from "@/components/shell/CandleLight";
import { DomainGate } from "@/components/shell/DomainGate";
import { RoomCheck } from "@/components/shell/RoomCheck";
import { ScreenLockProvider } from "@/components/shell/ScreenLock";
import { AuthProvider } from "@/lib/api/AuthProvider";
import { CastProvider } from "@/lib/cast/CastProvider";
import { getActiveDomain } from "@/lib/activeDomain";
import { isScreenshotMode } from "@/lib/screenshotMode";
import { roomThemes } from "@/theme";

/**
 * `theme.other` as CSS variables, so the SCSS modules read the same tokens the TSX does.
 *
 * Without this there are two palettes: `theme.other` for anything written in JS, and
 * hardcoded hexes in every `.module.scss`. They drift, and the symptom is a surface that is
 * warm on one screen and grey on the next with no single place to fix it.
 */
const cssVariablesResolver: CSSVariablesResolver = (mantineTheme) => ({
    variables: {
        "--ps-ground": mantineTheme.other.groundDark,
        "--ps-surface": mantineTheme.other.surfaceDark,
        "--ps-well": mantineTheme.other.wellDark,
        "--ps-hairline": mantineTheme.other.hairline,
        "--ps-hairline-strong": mantineTheme.other.hairlineStrong,
        "--ps-hairline-fade": mantineTheme.other.hairlineFade,
        "--ps-plate-rule": mantineTheme.other.plateRule,
        "--ps-hover-glow": mantineTheme.other.hoverGlow,
        "--ps-voice-glow": mantineTheme.other.voiceGlow,
        "--ps-voice-glow-soft": mantineTheme.other.voiceGlowSoft,
        "--ps-rack-edge": mantineTheme.other.rackEdge,
        "--ps-rack-tag-ink": mantineTheme.other.rackTagInk,
        "--ps-rack-string": mantineTheme.other.rackString,
        "--ps-wax": mantineTheme.other.rackWax,
        "--ps-wax-light": mantineTheme.other.rackWaxLight,
        "--ps-wax-deep": mantineTheme.other.rackWaxDeep,
        "--ps-rack-brass": mantineTheme.other.rackBrass,
        "--ps-rack-brass-light": mantineTheme.other.rackBrassLight,
        "--ps-rack-brass-deep": mantineTheme.other.rackBrassDeep,
        "--ps-honor-gold": mantineTheme.other.honorGold,
        "--ps-accent-rgb": mantineTheme.other.accentRgb,
        "--ps-edge-rgb": mantineTheme.other.edgeRgb,
        "--ps-scrim-rgb": mantineTheme.other.scrimRgb,
        /**
         * The display titles' warm cream, and the drawer's body text: one token each rather
         * than a hex repeated across six stylesheets.
         */
        "--ps-title": mantineTheme.colors.brass[2],
        "--ps-text-warm": mantineTheme.other.textWarm,
        "--ps-diag-ready": mantineTheme.other.diagReady,
        "--ps-diag-pending": mantineTheme.other.diagPending,
        "--ps-diag-off": mantineTheme.other.diagOff,
        "--ps-diag-miss": mantineTheme.other.diagMiss,
        "--ps-diag-panel": mantineTheme.other.diagPanel,
    },
    light: {},
    dark: {
        /**
         * Secondary text is oak, not grey.
         *
         * Mantine's `dimmed` resolves to #828282 -- perfectly neutral, R=G=B -- and it
         * carries tile metadata, every page subtitle and the breadcrumbs. On the near-black
         * ground that reads faintly blue and dead, while the room and the details drawer use
         * warm secondaries a few lines away. Overriding the token rather than the call sites
         * warms roughly forty of them at once, and means `c="dimmed"` stays the right thing
         * to write.
         *
         * In `dark`, not `variables`: Mantine declares its own `dimmed` under the dark scheme's
         * selector, which is more specific than `:root`, so set here it was silently beaten and
         * every dimmed line measured #828282 anyway.
         */
        "--mantine-color-dimmed": mantineTheme.colors.oak[3],
    },
});

/**
 * Client providers.
 *
 * The QueryClient is created inside state rather than at module scope: a module-level client
 * is shared across every request on the server, which would leak one user's cached library
 * into another's response.
 */
export const Providers: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    /**
     * The room's look (§21). The server cannot know which room a tab is in -- that lives in the
     * browser's storage -- so the first render is the default room's, and the tab's own room
     * replaces it before the first paint. Nothing behind sign-in is drawn by then: the shell
     * waits for the session, which is only ever answered in the browser.
     */
    const [domain, setDomain] = useState<DomainKind>(DEFAULT_DOMAIN);

    useLayoutEffect(() => {
        const active = getActiveDomain();
        // The faces and the room's texture are CSS, keyed on this (globals.scss).
        document.documentElement.dataset.domain = active;
        setDomain(active);

        // Before the first paint, so no picture is ever drawn sharp (globals.scss).
        if (isScreenshotMode()) document.documentElement.dataset.screenshot = "";
    }, []);

    const [queryClient] = useState(
        () =>
            new QueryClient({
                defaultOptions: {
                    queries: {
                        // The library changes only when the worker scans, so refetching on
                        // every window focus is churn. Live updates arrive via SSE in phase 2.
                        refetchOnWindowFocus: false,
                        staleTime: 30_000,
                        retry: 1,
                    },
                },
            })
    );

    return (
        <MantineProvider
            theme={roomThemes[domain]}
            forceColorScheme="dark"
            cssVariablesResolver={cssVariablesResolver}
        >
            <QueryClientProvider client={queryClient}>
                <AuthProvider>
                    {/* Here rather than in the app shell, so it covers the tasting and the
                        showcase as well (§12c "The screen lock"). */}
                    <ScreenLockProvider>
                        {/* Inside the lock, which tells it when to put the rack back up --
                            the gate's rack is the lock's only face; around everything, so the
                            tasting and the showcase are guarded as well (§21). A room that is off is left
                            before the gate is reached, so a fallback into a guarded room
                            still meets it. */}
                        <RoomCheck>
                            <DomainGate>
                                {/* Here rather than on the item page or in the app shell, so a
                                    cast survives Next and Prev moving to another item, and the
                                    tasting outside the shell shares it (§11, §14g). */}
                                <CastProvider>{children}</CastProvider>
                            </DomainGate>
                        </RoomCheck>
                    </ScreenLockProvider>
                    {/* Here rather than in the app shell, so it is over the tasting too. */}
                    <WarmingHud />
                    {/* Here too: the tasting and the showcase are somebody using the site. */}
                    <ActivityBeacon />
                    {/* Here too: the sign-in card has a gilt button to catch it. */}
                    <CandleLight />
                </AuthProvider>
            </QueryClientProvider>
        </MantineProvider>
    );
};
