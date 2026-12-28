"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Box, VisuallyHidden } from "@mantine/core";

import type { DomainKind, HeroTile } from "@private-stock/core";

import { pictureAspect } from "@/lib/arrangement";
import { rememberReturn } from "@/lib/returnTo";

import { currentDevice, pickGreeting } from "./greetings";
import classes from "./LibraryRoom.module.scss";

/**
 * The jumbotron's wall (§14).
 *
 * The viewer's stills, topped up with covers, drifting down in tilted columns at their own
 * speeds across the whole band, each picture at its own shape. The only words are a quiet
 * greeting in the corner (`greetings.ts`), drawn once when the wall appears. Pointing at a column stops it and names the film under the pointer; a picture
 * opens its film at that still. Nothing swaps: the pictures are dealt once a visit, and only
 * move.
 */

const COLUMNS = 9;

/** The column the first picture (the still the visit drew) lands in: the middle. */
const FIRST_COLUMN = 4;

/**
 * A picture's height over its width, held to this range: a panorama would be a sliver and a
 * tall phone frame a pillar taking a whole column.
 */
const MIN_RATIO = 0.62;
const MAX_RATIO = 1.6;

/**
 * How long one pass of a column must be, in column widths, so it more than fills the band
 * however few pictures it has: a short column repeats its own.
 */
const MIN_SPAN = 7;

/** Seconds to fall one column width: slow enough to look at, plainly moving. */
const SECONDS_PER_WIDTH = 9;

/** Spread across the columns, so no two fall in step. */
const SPEEDS = [1, 0.8, 1.16, 0.9, 1.28, 0.85, 1.06, 0.94, 1.2];

const ratioOf = (tile: HeroTile): number =>
    Math.min(MAX_RATIO, Math.max(MIN_RATIO, 1 / pictureAspect(tile)));

/** Gap below each picture, as a fraction of the column width, for the span's arithmetic. */
const GAP_SPAN = 0.08;

const buildColumns = (tiles: HeroTile[]) =>
    Array.from({ length: COLUMNS }, (_, column) => {
        const own = tiles.filter((_, i) => (i + FIRST_COLUMN) % COLUMNS === column);
        const pass: HeroTile[] = [];
        let span = 0;

        while (own.length > 0 && span < MIN_SPAN) {
            for (const tile of own) {
                pass.push(tile);
                span += ratioOf(tile) + GAP_SPAN;
            }
        }

        const seconds = (span * SECONDS_PER_WIDTH) / SPEEDS[column % SPEEDS.length];

        return {
            pass,
            seconds,
            // Started part-way, so the columns do not all begin with their tops in a row.
            delay: -seconds * ((column * 0.618) % 1),
        };
    });

/** Shows a picture once it has arrived, so the wall fills softly rather than in strips. */
const reveal = (image: HTMLImageElement | null) => {
    if (image?.complete && image.naturalWidth > 0) image.dataset.loaded = "";
};

export const HeroWall: React.FC<{ tiles: HeroTile[]; domain: DomainKind }> = ({
    tiles,
    domain,
}) => {
    // Once a mount, which the room keys by its domain: it does not change while being read.
    const [greeting] = useState(() => pickGreeting(domain, new Date(), currentDevice()));
    const [onScreen, setOnScreen] = useState(true);
    const box = useRef<HTMLDivElement>(null);
    const columns = useMemo(() => buildColumns(tiles), [tiles]);

    // Columns scrolled out of sight stop falling rather than keep the compositor busy.
    useEffect(() => {
        const element = box.current;

        if (!element) return;

        const observer = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting));

        observer.observe(element);

        return () => observer.disconnect();
    }, []);

    return (
        <Box
            ref={box}
            className={`${classes.bleed} ${classes.wall}`}
            data-paused={!onScreen || undefined}
        >
            {/* The page's heading, for those who cannot see the wall it stands in for. */}
            <VisuallyHidden component="h1">Home</VisuallyHidden>
            <div className={classes.wallStage}>
                <div className={classes.wallColumns}>
                    {columns.map((column, c) => (
                        <div
                            key={c}
                            className={classes.wallColumn}
                            style={{
                                animationDuration: `${column.seconds.toFixed(1)}s`,
                                animationDelay: `${column.delay.toFixed(1)}s`,
                            }}
                        >
                            {/* Drawn twice, so a column moved by exactly half lands where it began. */}
                            {[...column.pass, ...column.pass].map((tile, i) => (
                                <Link
                                    key={i}
                                    href={`/media/${tile.mediaId}${tile.atMs === null ? "" : `?at=${Math.round(tile.atMs)}`}`}
                                    prefetch={false}
                                    // The shelves below are the way in by keyboard; a hundred
                                    // tab stops in moving columns would be none at all.
                                    tabIndex={-1}
                                    aria-hidden
                                    className={classes.wallTile}
                                    style={{ aspectRatio: `1 / ${ratioOf(tile).toFixed(4)}` }}
                                    onClick={rememberReturn}
                                >
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        src={tile.url}
                                        alt=""
                                        // Lazy, so the columns a phone hides are never fetched.
                                        loading="lazy"
                                        decoding="async"
                                        draggable={false}
                                        ref={reveal}
                                        onLoad={(event) => reveal(event.currentTarget)}
                                    />
                                    <span className={classes.wallCaption}>{tile.title}</span>
                                </Link>
                            ))}
                        </div>
                    ))}
                </div>

                <div className={classes.wallScrim} />
            </div>

            <p className={classes.wallGreeting}>{greeting}</p>
        </Box>
    );
};
