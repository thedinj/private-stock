"use client";

import { Suspense } from "react";
import Link from "next/link";
import { AppShell, Badge, Group } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";

import { AccountMenu } from "@/components/shell/AccountMenu";
import { ActivityRail } from "@/components/shell/ActivityRail";
import { AppBar, AppStrip } from "@/components/shell/AppMenu";
import { ArrivalScroll } from "@/components/shell/ArrivalScroll";
import { HeaderPlaceSlot } from "@/components/shell/HeaderPlace";
import { useHeaderPlace } from "@/components/shell/headerPlaceStore";
import { HeaderPlateTitle } from "@/components/shell/HeaderPlateTitle";
import { HeaderSearch } from "@/components/shell/HeaderSearch";
import { LockCellar } from "@/components/shell/LockCellar";
import { PageTurn } from "@/components/shell/PageTurn";
import { PrivateScreening } from "@/components/shell/PrivateScreening";
import { BusySeal } from "@/components/shell/BusySeal";
import { DomainSwitcher } from "@/components/shell/DomainSwitcher";
import { UpdateNotice } from "@/components/shell/UpdateNotice";
import { useHeaderAway } from "@/components/shell/useHeaderAway";
import { RequireAuth } from "@/lib/api/AuthProvider";
import { useLibraryStats } from "@/lib/api/libraries";
import { useBottomBarHeld } from "@/lib/bottomBar";

// The page turn and the morph's pseudo-elements (§14, "Motion"). Global, because
// `::view-transition-*` hangs off the document root, which no module class can reach.
import "./viewTransitions.scss";

/**
 * The application shell.
 *
 * Responsive from the start (§14): the menu is a strip beside the page and, below the `sm`
 * breakpoint, a bar under it; the header, the menu and the page each pay the safe-area insets
 * that `viewport-fit=cover` in the root layout buys.
 *
 * The menu lives in its own component behind a Suspense boundary. It reads the current
 * library from the URL, and `useSearchParams` called directly in a shared layout opts every
 * page under that layout out of static rendering — the build fails on `/duplicates` for a
 * hook the duplicates page has never heard of.
 */
const AppLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const isMobile = useMediaQuery("(max-width: 48em)");
    /** A page about one picture keeps its way back up here (§14b). */
    const { taken: headerTaken } = useHeaderPlace();
    const roomShown = !(isMobile && headerTaken);
    const { away, show } = useHeaderAway();
    /** A phone's menu bar: not under a picture, and not where something else has the bottom. */
    const bottomBarHeld = useBottomBarHeld();
    const barFits = Boolean(isMobile) && !headerTaken;

    // For the "Scanning" badge only. One shared query rather than a copy here: `useLibraryStats`
    // owns the poll interval, and the interval is the part that turned out to matter (§20).
    const { data: stats } = useLibraryStats();

    return (
        <RequireAuth>
            <AppShell
                // The bar is 56px of chrome *plus* whatever the phone puts above it. Passing a
                // bare 56 is what makes a notched device draw the title under its own status
                // bar: `viewport-fit=cover` in the root layout is what lets the ground colour
                // reach the edges, and the cost of that is paying the insets here (§14).
                //
                // Collapsed takes the header's offset with it, so the strip and every row pinned
                // under the header follow it up. The page itself must not: see Main below.
                header={{ height: "calc(56px + var(--ps-safe-top))", collapsed: away }}
                navbar={{
                    width: "calc(76px + var(--ps-safe-left))",
                    breakpoint: "sm",
                    collapsed: { mobile: true },
                }}
                // Mantine adds the gesture bar's inset to this itself.
                footer={{ height: 56, collapsed: !barFits || bottomBarHeld || away }}
                padding={isMobile ? "sm" : "md"}
            >
                <AppShell.Header style={{ paddingTop: "var(--ps-safe-top)" }} onFocusCapture={show}>
                    <Group
                        h="100%"
                        justify="space-between"
                        wrap="nowrap"
                        // The same padding the page body uses, rather than a fixed `md`, so
                        // the wordmark sits on the content column at both breakpoints.
                        style={{
                            paddingInlineStart:
                                "calc(var(--app-shell-padding) + var(--ps-safe-left))",
                            paddingInlineEnd:
                                "calc(var(--app-shell-padding) + var(--ps-safe-right))",
                        }}
                    >
                        <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
                            {roomShown && (
                                <Group gap={8} wrap="nowrap">
                                    <Link
                                        href="/"
                                        aria-label="Home"
                                        style={{
                                            color: "inherit",
                                            display: "flex",
                                            alignItems: "center",
                                            minWidth: 44,
                                            minHeight: 44,
                                        }}
                                    >
                                        <BusySeal size={26} />
                                    </Link>
                                    {/* The room's name, which is also the way to the others
                                    (§21). The seal stays the way home. */}
                                    <DomainSwitcher />
                                </Group>
                            )}
                            {/* The plate's title, once the plate has scrolled away. */}
                            {!headerTaken && <HeaderPlateTitle />}
                            <HeaderPlaceSlot />
                        </Group>

                        {/* The header search (§14): a box in the middle of the bar on a wide
                            screen, an icon at its end on a phone. */}
                        {!isMobile && (
                            <Suspense fallback={null}>
                                <HeaderSearch compact={false} />
                            </Suspense>
                        )}

                        <Group gap={isMobile ? 0 : "xs"} wrap="nowrap">
                            {stats?.scanning && (
                                <Badge color="brass" variant="light" visibleFrom="xs">
                                    Scanning
                                </Badge>
                            )}
                            {/* No queue depth here.

                                "14 queued" is the state of the worker, not of the library:
                                it goes up when something is being made and down when it is
                                made, and there is nothing a person can do with the number in
                                between. It sat on every screen including the front door,
                                which is the one place the app is supposed to be about the
                                collection rather than about the machine. The queue is on the
                                admin screen in full, where somebody can act on it.

                                "Scanning" stays: the catalogue is growing under you, which
                                changes what you are looking at. */}
                            {/* Shuffled videos, full screen, from anywhere (§14h). */}
                            <PrivateScreening shown={roomShown} />
                            {/* Only in the cellar, for an account with a PIN (§12c). */}
                            <LockCellar />
                            {isMobile && (
                                <Suspense fallback={null}>
                                    <HeaderSearch compact />
                                </Suspense>
                            )}
                            {/* A phone's header over a picture is full: the way back is the
                                way to this. */}
                            {roomShown && <AccountMenu withReview={Boolean(isMobile)} />}
                        </Group>
                    </Group>
                    {/* Along the header's bottom edge, under every page (§14, "Waiting"). */}
                    <ActivityRail />
                </AppShell.Header>

                {/* The menu (§14 "The menu"): a strip beside the page, or a bar under it on a
                    phone. Behind Suspense for the reason above. */}
                <AppShell.Navbar>
                    <Suspense fallback={null}>
                        <AppStrip />
                    </Suspense>
                </AppShell.Navbar>
                {barFits && (
                    <AppShell.Footer component="nav" aria-label="Menu">
                        <Suspense fallback={null}>
                            <AppBar />
                        </Suspense>
                    </AppShell.Footer>
                )}

                {/* The gesture bar sits on top of the last thing on the page, so the page has
                    to end above it. Padding rather than margin: a scroll container's margin
                    collapses and the bottom of the library goes back under the bar.

                    **The offsets have to be restated.** AppShell.Main's own rule is
                    `calc(var(--app-shell-navbar-offset) + var(--app-shell-padding))`, and that
                    first term is the entire reason the page clears the sidebar. Overriding the
                    padding with the second term alone drops it, and the library slides under
                    the navbar — which is exactly what happened. Logical properties, to match
                    the rule being replaced.

                    **The top and the foot are fixed sums, not Mantine's offsets.** Those go to
                    nothing as the header and the bar slide away, and the page would jump by
                    their height under the finger that is scrolling it. */}
                <AppShell.Main
                    style={{
                        paddingTop: "calc(56px + var(--ps-safe-top) + var(--app-shell-padding))",
                        paddingInlineStart:
                            "calc(var(--app-shell-navbar-offset, 0rem) + var(--app-shell-padding) + var(--ps-safe-left))",
                        paddingInlineEnd:
                            // `--ps-tray` is the panel beside the picture (`Tray`), which the page moves
                            // over for.
                            "calc(var(--app-shell-aside-offset, 0rem) + var(--app-shell-padding) + var(--ps-safe-right) + var(--ps-tray, 0px))",
                        paddingBottom: `calc(${barFits && !bottomBarHeld ? 56 : 0}px + var(--app-shell-padding) + var(--ps-safe-bottom))`,
                    }}
                >
                    {children}
                </AppShell.Main>
            </AppShell>

            <UpdateNotice />
            <ArrivalScroll />
            {/* Its own Suspense boundary, for the reason the nav has one: it reads the search
                params, and a bare `useSearchParams` in a shared layout opts every page out of
                static rendering. */}
            <Suspense fallback={null}>
                <PageTurn />
            </Suspense>
        </RequireAuth>
    );
};

export default AppLayout;
