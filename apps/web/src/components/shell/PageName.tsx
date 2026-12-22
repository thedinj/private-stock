"use client";

import { useEffect } from "react";
import { VisuallyHidden } from "@mantine/core";

import { setFoldedTitle } from "./foldedTitle";

/**
 * A page's name with no plate under it (§14b "The library without its plate").
 *
 * The library alone opens on its pictures, so its name is in the header from the start, in the
 * slot every other page's name rises into once its plate has scrolled away. The `h1` is still
 * here for a screen reader: the header's copy is hidden from one.
 */
export const PageName: React.FC<{ name: string }> = ({ name }) => {
    useEffect(() => {
        setFoldedTitle(name);

        return () => setFoldedTitle(null);
    }, [name]);

    return <VisuallyHidden component="h1">{name}</VisuallyHidden>;
};
