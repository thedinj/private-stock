"use client";

import type { ShownTagPicture, TagPicturePanels } from "@private-stock/core";

import classes from "./TagPictureArt.module.scss";

/**
 * A tag's picture wherever one is drawn (§6 "A keyword's picture from who it is on"): the one it
 * has, or, for a keyword that is on performers or sources, several of theirs in slanted panels.
 * One component, so a keyword looks the same in a list, a tag box, a menu and on its own page.
 *
 * Without `className` it fills the box it is put in, which clips it. With one, that class sizes
 * it, as it would an `img`.
 */

interface TagPictureArtProps {
    picture: ShownTagPicture;
    /** Which rendering: the 600-pixel one for a tile, the 240 for anything at 72-108 pixels. */
    size: "large" | "small";
    alt?: string;
    className?: string;
    /** The tag is a performer: what a sizing class reads for the portrait shape. */
    portrait?: boolean;
}

/**
 * The panels' whole width, as a share of the picture's. Past its edges, so the outer panels'
 * slanted sides are cut off rather than showing a wedge of the ground behind them.
 */
const SPREAD = 116;
/** One panel by itself: centered on the ground, so it does not pass for the keyword's own frame. */
const ALONE = 52;

const Panels: React.FC<{ panels: TagPicturePanels["panels"]; size: "large" | "small" }> = ({
    panels,
    size,
}) => {
    const width = panels.length === 1 ? ALONE : SPREAD / panels.length;
    const start = (100 - width * panels.length) / 2;

    return panels.map((panel, index) => (
        <span
            key={panel.url}
            className={classes.panel}
            data-alone={panels.length === 1 || undefined}
            data-wide={panels.length < 3 || undefined}
            style={{ left: `${start + index * width}%`, width: `${width}%` }}
        >
            <span className={classes.upright}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                    src={size === "large" ? panel.url : panel.smallUrl}
                    alt=""
                    loading="lazy"
                    decoding="async"
                />
            </span>
        </span>
    ));
};

export const TagPictureArt: React.FC<TagPictureArtProps> = ({
    picture,
    size,
    alt = "",
    className,
    portrait,
}) =>
    picture.source === "carriers" ? (
        <span
            className={`${classes.art} ${className ?? classes.fill}`}
            data-size={size}
            data-panels
            role={alt ? "img" : undefined}
            aria-label={alt || undefined}
        >
            <Panels panels={picture.panels} size={size} />
        </span>
    ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={size === "large" ? picture.url : picture.smallUrl}
            alt={alt}
            className={className}
            data-portrait={portrait || undefined}
            loading="lazy"
            decoding="async"
        />
    );
