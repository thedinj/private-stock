"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

import { nextScrolledAway, type ScrolledAway } from "@/lib/scrolledAway";

/**
 * Whether the header, and a phone's menu bar with it, has slid out of the way (§14 "The header").
 *
 * It stays while it is in use: the focus in it, a menu open from it, or the filters open over the
 * page, whose panel hangs from the row beneath it.
 */
export const useHeaderAway = (): { away: boolean; show: () => void } => {
    const pathname = usePathname();
    const [away, setAway] = useState(false);
    const last = useRef<ScrolledAway>({ y: 0, away: false });

    const show = useCallback(() => {
        last.current = { ...last.current, away: false };
        setAway(false);
    }, []);

    useEffect(() => {
        last.current = { y: window.scrollY, away: false };
        setAway(false);
    }, [pathname]);

    useEffect(() => {
        const inUse = () =>
            document.querySelector(
                ".mantine-AppShell-header :focus-visible, .mantine-AppShell-header input:focus, " +
                    '.mantine-AppShell-header [aria-expanded="true"], [data-filtering]'
            ) !== null;

        const onScroll = () => {
            const root = document.documentElement;
            const y = Math.min(Math.max(window.scrollY, 0), root.scrollHeight - root.clientHeight);
            const next = nextScrolledAway(last.current, y);

            last.current = next.away && !last.current.away && inUse() ? { y, away: false } : next;
            setAway(last.current.away);
        };

        window.addEventListener("scroll", onScroll, { passive: true });

        return () => window.removeEventListener("scroll", onScroll);
    }, []);

    return { away, show };
};
