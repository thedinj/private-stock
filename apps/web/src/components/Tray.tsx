"use client";

import { useEffect, useRef } from "react";
import { Drawer } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";

import classes from "./Tray.module.scss";

/** How wide it is beside the picture; on a narrow window, under half of it. */
const WIDTH = "min(520px, 45vw)";

/** The tray showing now, by how it is closed: there is room beside the picture for one. */
let showing: { close: () => void } | null = null;

/**
 * A panel to work from while the picture stays in view (§14b "The trays"): the contact sheet, and
 * Find. From the right, with the page moved over for it, or from the foot of a phone held upright,
 * under the picture.
 *
 * Not a dialogue: the page beside it goes on working, its keys included, and nothing dims. It
 * stays until it is closed, or until the other tray opens in its place.
 *
 * The page makes room by `--ps-tray`, which the shell and a picture filling the screen both
 * subtract.
 */
export const Tray: React.FC<{
    opened: boolean;
    onClose: () => void;
    title: React.ReactNode;
    children: (portrait: boolean) => React.ReactNode;
}> = ({ opened, onClose, title, children }) => {
    // Asked at once: open as the next item arrives, it would first take room beside the picture.
    const portrait =
        useMediaQuery("(orientation: portrait) and (max-width: 48em)", false, {
            getInitialValueInEffect: false,
        }) ?? false;
    const close = useRef(onClose);

    close.current = onClose;

    useEffect(() => {
        if (!opened) return;

        const mine = { close: () => close.current() };

        showing?.close();
        showing = mine;

        return () => {
            if (showing === mine) showing = null;
        };
    }, [opened]);

    useEffect(() => {
        if (!opened) return;

        const root = document.documentElement;
        const clear = () => {
            root.style.removeProperty("--ps-tray");
            delete root.dataset.tray;
        };

        if (portrait) {
            clear();
        } else {
            root.style.setProperty("--ps-tray", WIDTH);
            root.dataset.tray = "side";
        }

        return () => {
            // The one that opened in this one's place has set them again, or will.
            if (showing === null) clear();
        };
    }, [opened, portrait]);

    return (
        <Drawer
            opened={opened}
            onClose={onClose}
            position={portrait ? "bottom" : "right"}
            size={portrait ? "60%" : WIDTH}
            title={title}
            withOverlay={false}
            lockScroll={false}
            trapFocus={false}
            className={portrait ? undefined : classes.side}
            classNames={{
                inner: classes.inner,
                header: classes.header,
                content: classes.content,
                body: classes.body,
            }}
        >
            {children(portrait)}
        </Drawer>
    );
};
