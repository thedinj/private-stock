"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Box, Button, Group, Text } from "@mantine/core";

import type { HeroLead, HeroTile } from "@private-stock/core";

import { pictureAspect } from "@/lib/arrangement";
import { rememberReturn } from "@/lib/returnTo";

import { leadCopy } from "./heroLead";
import classes from "./LibraryRoom.module.scss";

/**
 * The jumbotron's wall (§14).
 *
 * The viewer's stills, topped up with covers, drifting down in tilted columns at their own
 * speeds behind the copy, each picture at its own shape. The wall is ambience: one thing is
 * still offered, the lead, which the copy names and Play opens -- its picture on the wall is
 * ringed in brass. Pointing at a column stops it; a picture opens its film at that still.
 * Nothing swaps: the pictures are dealt once a visit, and only move.
 */

const COLUMNS = 7;

/** The column the lead lands in: right of centre, clear of the copy. */
const LEAD_COLUMN = 4;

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
const SPEEDS = [1, 0.8, 1.16, 0.9, 1.28, 0.85, 1.06];

const ratioOf = (tile: HeroTile): number =>
    Math.min(MAX_RATIO, Math.max(MIN_RATIO, 1 / pictureAspect(tile)));

/** Gap below each picture, as a fraction of the column width, for the span's arithmetic. */
const GAP_SPAN = 0.08;

const buildColumns = (tiles: HeroTile[]) =>
    Array.from({ length: COLUMNS }, (_, column) => {
        const own = tiles.filter((_, i) => (i + LEAD_COLUMN) % COLUMNS === column);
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

export const HeroWall: React.FC<{ tiles: HeroTile[]; lead: HeroLead }> = ({ tiles, lead }) => {
    const [onScreen, setOnScreen] = useState(true);
    const box = useRef<HTMLDivElement>(null);
    const columns = useMemo(() => buildColumns(tiles), [tiles]);
    const leadKey = lead.type === "still" ? lead.still.artifactId : null;
    const { title, href, eyebrow, facts } = leadCopy(lead);
    const line = facts.filter(Boolean);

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
                                    // The copy's Play is the way in by keyboard; a hundred tab
                                    // stops in moving columns would be none at all.
                                    tabIndex={-1}
                                    aria-hidden
                                    className={classes.wallTile}
                                    data-lead={tile.key === leadKey || undefined}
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

            <Box className={classes.wallCopy}>
                <Text className={classes.eyebrow}>{eyebrow}</Text>
                <h1 className={classes.heroTitle}>{title}</h1>
                {line.length > 0 && <Text className={classes.heroLine}>{line.join(" · ")}</Text>}
                <Group gap="sm" wrap="wrap">
                    <Button
                        component={Link}
                        href={href}
                        color="brass"
                        size="md"
                        onClick={rememberReturn}
                    >
                        Play
                    </Button>
                    {lead.type === "still" && (
                        <Button component={Link} href="/captures" variant="default" size="md">
                            All stills
                        </Button>
                    )}
                </Group>
            </Box>
        </Box>
    );
};
