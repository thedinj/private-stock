"use client";

import { ActionIcon, Box, Kbd, Menu, Tooltip, type ActionIconProps } from "@mantine/core";

import { Burst } from "@/components/media/Burst";
import { HeartGlyph } from "@/components/media/Glyph";

import classes from "./FavoriteToggle.module.scss";

/**
 * The heart: one person's favourite mark, on an item or a tag (§6, §6 "Favourite tags").
 *
 * One component so the two cannot drift into two hearts. Oxblood rather than brass for
 * `MediaTile`'s reason -- a brass mark reads as a rating. A tag that has been honored wears a
 * crown on it (§6 "Honors"); `TagHeart` is what offers them.
 *
 * **Controlled**, as `RatingControl` is: it says what was clicked, and the caller saves and
 * passes back what to show, optimistic value included. `burst` plays the celebration; a new
 * key plays it again.
 */

/** A celebration in progress: a new heart, or honors just bestowed. */
export interface HeartBurst {
    key: number;
    glyph: "heart" | "honors";
}

/** The heart in pixels when nothing says otherwise: the height the character was. */
const HEART_PX = 16;

interface FavoriteToggleProps {
    /** What to show: the caller's optimistic value, not merely what is stored. */
    favorite: boolean;
    onToggle: () => void;
    /** One tier above the heart, which it implies. Tags only. */
    honored?: boolean;
    /** Pressing it opens the menu it stands in, rather than toggling. */
    menu?: boolean;
    /** The celebration in progress, if any. */
    burst: HeartBurst | null;
    /** Names the `H` key in the tooltip -- only where the page actually binds it. */
    shortcut?: boolean;
    size?: ActionIconProps["size"];
    /** The heart itself, in pixels: grown beside large glasses. */
    glyphSize?: number;
    /** What is being favourited, for a screen reader on a page of many hearts. */
    subject?: string;
}

export const FavoriteToggle: React.FC<FavoriteToggleProps> = ({
    favorite,
    honored = false,
    menu = false,
    onToggle,
    burst,
    shortcut = false,
    size = "input-sm",
    glyphSize = HEART_PX,
    subject,
}) => {
    const action = menu
        ? honored
            ? "Honoured"
            : "Favourite"
        : favorite
          ? "Remove from favourites"
          : "Add to favourites";
    const label = subject ? `${action}: ${subject}` : action;

    const button = (
        <ActionIcon
            variant="subtle"
            color={favorite ? "oxblood" : "gray"}
            size={size}
            aria-label={label}
            // A menu's button is not a switch; the menu says what it can do.
            aria-pressed={menu ? undefined : favorite}
            aria-keyshortcuts={shortcut ? "h" : undefined}
            onClick={onToggle}
        >
            {/* Keyed by the celebration so a new favourite beats again rather than reusing the
                span. */}
            <span
                key={burst?.key ?? "still"}
                data-on={favorite || undefined}
                className={burst !== null ? `${classes.glyph} ${classes.beat}` : classes.glyph}
            >
                <HeartGlyph
                    // The crown takes its room from the heart, so the pair is drawn larger to keep
                    // the heart the size of the plain ones beside it.
                    size={honored ? Math.round(glyphSize * 1.25) : glyphSize}
                    mark={honored ? "honored" : favorite ? "favorite" : "none"}
                />
            </span>
        </ActionIcon>
    );

    return (
        // A wrapper for the burst, because the icon clips what overflows it.
        <Box component="span" className={classes.anchor}>
            <Tooltip
                label={
                    <>
                        {action}
                        {shortcut && (
                            <>
                                {" "}
                                <Kbd size="xs">H</Kbd>
                            </>
                        )}
                    </>
                }
            >
                {menu ? <Menu.Target>{button}</Menu.Target> : button}
            </Tooltip>
            {burst !== null && <Burst key={burst.key} glyph={burst.glyph} reach="2.5rem" />}
        </Box>
    );
};
