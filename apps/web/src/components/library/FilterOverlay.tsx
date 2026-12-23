"use client";

import { useEffect, useRef } from "react";
import { Badge, Box, Button } from "@mantine/core";

import { popupShowing } from "@/lib/popupShowing";
import { isTypingTarget } from "@/lib/typingTarget";

import classes from "./FilterOverlay.module.scss";

/**
 * The filters opened over a list, and the button that opens them: the library's and the Tags
 * pages' (§14e "The filters open over the pictures").
 *
 * What is in the list says how it takes part. `data-under-filters` marks what the panel covers,
 * where a click only closes it; `data-beside-filters` marks words that must stay readable, which
 * move aside for it.
 */

/** Air between the panel's foot and the window's. */
const PANEL_FOOT_PX = 12;

interface FiltersButtonProps {
    ref?: React.Ref<HTMLButtonElement>;
    /** How many filters are set. */
    count: number;
    opened: boolean;
    onClick: () => void;
    height?: string;
}

export const FiltersButton: React.FC<FiltersButtonProps> = ({
    ref,
    count,
    opened,
    onClick,
    height,
}) => (
    <Button
        ref={ref}
        variant="default"
        px="sm"
        h={height}
        onClick={onClick}
        aria-expanded={opened}
        data-open={opened || undefined}
        className={classes.button}
        rightSection={
            count > 0 ? (
                <Badge size="sm" circle color="brass" aria-label={`${count} set`}>
                    {count}
                </Badge>
            ) : null
        }
    >
        Filters
    </Button>
);

interface FilterOverlayProps {
    opened: boolean;
    onClose: () => void;
    /** Where the focus goes when Escape closes the panel from inside it. */
    buttonRef: React.RefObject<HTMLButtonElement | null>;
    /** The pinned row's height, which the panel sits beneath. */
    toolbarHeight: number;
    panel: React.ReactNode;
    children: React.ReactNode;
}

export const FilterOverlay: React.FC<FilterOverlayProps> = ({
    opened,
    onClose,
    buttonRef,
    toolbarHeight,
    panel,
    children,
}) => {
    const panelRef = useRef<HTMLDivElement>(null);

    /**
     * The panel ends at the window's foot wherever the page is scrolled.
     *
     * A fixed height is only right once the panel has pinned under the working row; above that
     * it starts lower, by however much the page above it takes, and its last filters would hang
     * below the window. Written to the element, not state: this runs on every scroll frame.
     */
    useEffect(() => {
        const element = panelRef.current;

        if (!opened || !element) return;

        let frame = 0;

        const fit = () => {
            frame = 0;
            const pinnedTop = parseFloat(getComputedStyle(element).top) || 0;
            const top = Math.max(element.getBoundingClientRect().top, pinnedTop);
            element.style.maxHeight = `${document.documentElement.clientHeight - top - PANEL_FOOT_PX}px`;
        };
        const schedule = () => {
            if (!frame) frame = requestAnimationFrame(fit);
        };

        fit();
        window.addEventListener("scroll", schedule, { passive: true });
        window.addEventListener("resize", schedule);
        // The header coming back pushes it down.
        element.addEventListener("transitionend", schedule);
        // The line of chips above it moves its top.
        const resized = new ResizeObserver(schedule);
        resized.observe(document.body);

        return () => {
            cancelAnimationFrame(frame);
            window.removeEventListener("scroll", schedule);
            window.removeEventListener("resize", schedule);
            element.removeEventListener("transitionend", schedule);
            resized.disconnect();
        };
    }, [opened]);

    /**
     * Escape closes the panel, one thing per press: a menu or a list of names over it first, then
     * a box being typed in, then the panel. In the capture phase, so what is showing is asked
     * before the press has closed it.
     */
    useEffect(() => {
        if (!opened) return;

        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape" || popupShowing()) return;

            const inside = panelRef.current?.contains(document.activeElement) ?? false;

            if (isTypingTarget(event.target)) {
                if (inside && event.target instanceof HTMLElement) event.target.blur();

                return;
            }

            onClose();
            if (inside) buttonRef.current?.focus();
        };

        document.addEventListener("keydown", onKeyDown, true);

        return () => document.removeEventListener("keydown", onKeyDown, true);
    }, [opened, onClose, buttonRef]);

    /**
     * With the panel open, a click on the list closes it and does nothing else: the tile under
     * the pointer is half covered, and was not what the click was for.
     */
    const closeOverList = (event: React.MouseEvent) => {
        if (!opened || !(event.target instanceof Element)) return;
        if (!event.target.closest("[data-under-filters]")) return;

        event.preventDefault();
        event.stopPropagation();
        onClose();
    };

    return (
        <Box
            className={classes.body}
            data-filtering={opened || undefined}
            onClickCapture={closeOverList}
            __vars={{ "--filters-toolbar-h": `${toolbarHeight}px` }}
        >
            {opened && (
                <Box ref={panelRef} className={classes.panel} role="region" aria-label="Filters">
                    {panel}
                </Box>
            )}
            <Box className={classes.content}>{children}</Box>
        </Box>
    );
};
