"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Box } from "@mantine/core";

import { TAG_BROWSE_PAGE_SIZE, type TagBrowseRow, type TagScope } from "@private-stock/core";

import { TagRowActions } from "@/components/tags/TagRowActions";

import { TagHeart } from "./TagHeart";
import classes from "./TagHang.module.scss";
import { TagPictureArt } from "./TagPictureArt";
import { tagFigures } from "./tagFigures";

/**
 * A facet hung like a salon wall (§6 "Tags: five views"): every tag a framed picture, the ones
 * that matter most to the viewer hung larger, packed edge to edge.
 *
 * The performers' default, and the most attractive way into any facet: a face, or a place's
 * best frame, at a size the library grid never shows. Larger are the viewer's hearts and the
 * biggest few of each page in the current order -- per page, so a page arriving below never
 * re-hangs the frames above it.
 *
 * At rest a frame says only its name. Hovering it lifts the ledger -- the cheap facts every
 * view states -- over the lower part of the picture. A touch screen has no hover: a long press
 * lifts it instead, one frame at a time, and a tap anywhere -- the lifted picture included,
 * which then does not open the page -- or a second long press lowers it again.
 */

interface TagHangProps {
    rows: TagBrowseRow[];
    scope: TagScope;
    curator: boolean;
    seed: number;
    onDone: (message: string) => void;
}

/** At most this many large frames to a page: past it the wall is all large and nothing is. */
const LARGE_PER_PAGE = 5;
/** The biggest few of a page that hang large whether or not they are hearts. */
const BIGGEST_PER_PAGE = 2;

/** Long enough that a scroll's first touch never trips it, as a peek's long press (§6). */
const LONG_PRESS_MS = 500;
/** A finger that travels this far is scrolling, not pressing. */
const PRESS_SLOP_PX = 10;

/** Which tags hang large: per page of the list, the hearts and the biggest few, capped. */
export const hangLarge = (rows: TagBrowseRow[]): Set<string> => {
    const large = new Set<string>();

    for (let start = 0; start < rows.length; start += TAG_BROWSE_PAGE_SIZE) {
        const page = rows.slice(start, start + TAG_BROWSE_PAGE_SIZE);
        const biggest = [...page]
            .sort((a, b) => b.videoCount + b.imageCount - (a.videoCount + a.imageCount))
            .slice(0, BIGGEST_PER_PAGE);
        // Hearts first, the biggest of them first; then the biggest that are not hearts.
        const ranked = [
            ...page.filter((row) => row.favorite).sort((a, b) => b.videoCount - a.videoCount),
            ...biggest.filter((row) => !row.favorite),
        ];

        ranked.slice(0, LARGE_PER_PAGE).forEach((row) => large.add(row.tag.id));
    }

    return large;
};

const HangFrame: React.FC<{
    row: TagBrowseRow;
    large: boolean;
    scope: TagScope;
    curator: boolean;
    seed: number;
    onDone: (message: string) => void;
    /** Its ledger lifted by a long press. */
    lifted: boolean;
    onLift: (lifted: boolean) => void;
}> = ({ row, large, scope, curator, seed, onDone, lifted, onLift }) => {
    const { tag } = row;
    const pressTimer = useRef<number | undefined>(undefined);
    const pressStart = useRef<{ x: number; y: number } | null>(null);
    /** The press that lifted or lowered the ledger, so letting go is not also a tap. */
    const pressed = useRef(false);

    const cancelPress = (): void => {
        window.clearTimeout(pressTimer.current);
        pressTimer.current = undefined;
        pressStart.current = null;
    };

    useEffect(() => cancelPress, []);

    // Touch and pen only: a mouse has hover, and its right-click keeps the browser's menu.
    const onPointerDown = (event: React.PointerEvent): void => {
        // Cleared here rather than by the click after: Android ends a long press with
        // `contextmenu` and no click at all, and a flag left standing would eat the next tap.
        pressed.current = false;
        if (event.pointerType === "mouse") return;

        cancelPress();
        pressStart.current = { x: event.clientX, y: event.clientY };
        pressTimer.current = window.setTimeout(() => {
            pressTimer.current = undefined;
            pressed.current = true;
            onLift(!lifted);
        }, LONG_PRESS_MS);
    };

    const onPointerMove = (event: React.PointerEvent): void => {
        const start = pressStart.current;
        if (!start) return;
        if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > PRESS_SLOP_PX) {
            cancelPress();
        }
    };

    // The press's own click, and a tap on a lifted frame's picture, lower rather than navigate.
    // The name, the heart and the ⋯ still do what they do.
    const onClickCapture = (event: React.MouseEvent): void => {
        const onPicture = (event.target as Element).closest(`.${classes.picture}`) !== null;
        if (!pressed.current && !(lifted && onPicture)) return;

        event.preventDefault();
        event.stopPropagation();
        if (!pressed.current) onLift(false);
        pressed.current = false;
    };

    // A long press on a link is also the browser's own menu for it; the ledger is what was meant.
    const onContextMenu = (event: React.MouseEvent): void => {
        if (pressTimer.current !== undefined || pressed.current) event.preventDefault();
    };

    const profileHref = `/tags/${tag.id}?seed=${seed}`;
    // The tag's own picture, else the strip's first, which changes with the seed as a strip does.
    const cover = row.strip.find((item) => item.coverUrl)?.coverUrl;

    return (
        <Box
            className={classes.frame}
            data-large={large || undefined}
            data-portrait={tag.kind === "performer" || undefined}
            data-lifted={lifted || undefined}
            data-hang-frame
            data-tag-id={tag.id}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={() => cancelPress()}
            onPointerCancel={() => cancelPress()}
            onClickCapture={onClickCapture}
            onContextMenu={onContextMenu}
        >
            {/* The name is the link a screen reader announces; the picture is the same place. */}
            <Link href={profileHref} className={classes.picture} tabIndex={-1} aria-hidden>
                {tag.picture ? (
                    <TagPictureArt picture={tag.picture} size="large" />
                ) : cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={cover} alt="" loading="lazy" decoding="async" />
                ) : (
                    <Box className={classes.blank} />
                )}
            </Link>
            <Box className={classes.scrim} />

            <Box className={classes.menu}>
                <TagRowActions
                    tag={{ ...tag, mediaCount: row.videoCount + row.imageCount }}
                    scope={scope}
                    curator={curator}
                    onDone={onDone}
                    variant="menu"
                />
            </Box>

            <Box className={classes.plate}>
                <Box className={classes.nameLine}>
                    <Link
                        href={profileHref}
                        className={classes.name}
                        data-unnamed={tag.unnamed || undefined}
                    >
                        <span className={classes.words}>{tag.name}</span>
                    </Link>
                    <Box component="span" className={classes.heart}>
                        <TagHeart
                            tagId={tag.id}
                            kind={tag.kind}
                            stored={row.favorite}
                            size="md"
                            name={tag.name}
                        />
                    </Box>
                </Box>
                {/* Opened by hover, keyboard focus or a long press, by the rows trick: its height animates without
                    animating a height. */}
                <Box className={classes.reveal}>
                    <dl className={classes.ledger}>
                        {tagFigures(row).map((figure) => (
                            <div key={figure.label}>
                                <dt>{figure.label}</dt>
                                <dd>{figure.value}</dd>
                            </div>
                        ))}
                    </dl>
                </Box>
            </Box>
        </Box>
    );
};

export const TagHang: React.FC<TagHangProps> = ({ rows, scope, curator, seed, onDone }) => {
    const large = hangLarge(rows);
    const portraits = rows[0]?.tag.kind === "performer";
    const [liftedId, setLiftedId] = useState<string | null>(null);

    // A touch anywhere but the lifted frame lowers it. Capture, so a tap that is about to open
    // something else still lowers it on the way.
    useEffect(() => {
        if (liftedId === null) return;

        const lower = (event: PointerEvent): void => {
            const frame = (event.target as Element | null)?.closest("[data-hang-frame]");
            if (frame?.getAttribute("data-tag-id") !== liftedId) setLiftedId(null);
        };

        document.addEventListener("pointerdown", lower, true);

        return () => document.removeEventListener("pointerdown", lower, true);
    }, [liftedId]);

    return (
        <Box className={classes.wall} data-portrait={portraits || undefined}>
            {rows.map((row) => (
                <HangFrame
                    key={row.tag.id}
                    row={row}
                    large={large.has(row.tag.id)}
                    scope={scope}
                    curator={curator}
                    seed={seed}
                    onDone={onDone}
                    lifted={liftedId === row.tag.id}
                    onLift={(lift) => setLiftedId(lift ? row.tag.id : null)}
                />
            ))}
        </Box>
    );
};
