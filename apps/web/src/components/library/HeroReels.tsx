"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Box, Button, Text } from "@mantine/core";

import { SPRITE_COLUMNS, type HeroReel, type SpriteCue } from "@private-stock/core";

import { useSpriteCues } from "@/lib/api/sprites";
import { rememberReturn } from "@/lib/returnTo";
import { formatTimecode } from "@/lib/timecode";

import classes from "./LibraryRoom.module.scss";

/**
 * The jumbotron's reels (§14).
 *
 * Three films laid out end to end as strips of their own frames, drifting sideways in
 * alternate directions: the scrubber's sprite sheets (§9), so a strip is one sheet image and
 * its track, never a video decoder. The first is the film a still of the viewer's was taken
 * from, its moment marked.
 *
 * One thing is still offered. The copy names one film -- the first, or the one the pointer
 * last rested on -- and Play takes it; a frame opens its film at that frame. Nothing changes by
 * time: the strips move, the offer stays until somebody points elsewhere.
 */

/** Frames a strip runs, sampled evenly through the film: enough to be the whole film in brief. */
const MAX_FRAMES = 48;

/**
 * How fast a strip moves, at the desktop frame height. Slow enough to read a frame as it
 * passes, fast enough that it is plainly moving.
 */
const PX_PER_SECOND = 26;
const NOMINAL_HEIGHT = 104;

/** Spread across the strips, so three never move in lockstep. */
const SPEED_FACTORS = [1, 0.82, 1.14];

const sample = (cues: SpriteCue[], count: number): SpriteCue[] => {
    if (cues.length <= count) return cues;

    return Array.from({ length: count }, (_, i) => cues[Math.floor((i * cues.length) / count)]);
};

/**
 * Whether every sheet a strip draws from has arrived, so it fades in whole rather than painting
 * frame by frame. Sheets are versioned and cached for good, so a second visit is instant.
 */
const useSheetsLoaded = (urls: string[]): boolean => {
    const key = urls.join("\n");
    const [loadedKey, setLoadedKey] = useState<string | null>(null);

    useEffect(() => {
        if (key === "") return;

        let cancelled = false;
        const pending = key.split("\n").map(
            (url) =>
                new Promise<void>((resolve) => {
                    const image = new Image();

                    image.onload = () => resolve();
                    // A sheet that fails still shows the strip: its frames are blank wells.
                    image.onerror = () => resolve();
                    image.src = url;
                })
        );

        void Promise.all(pending).then(() => {
            if (!cancelled) setLoadedKey(key);
        });

        return () => {
            cancelled = true;
        };
    }, [key]);

    return key !== "" && loadedKey === key;
};

/**
 * One frame, cut from its sheet at the strip's height. Sizes are multiples of `--reel-h`, so
 * the frame height can change with the screen in CSS alone.
 */
const frameStyle = (cue: SpriteCue): React.CSSProperties => {
    const unit = (ratio: number) => `calc(var(--reel-h) * ${ratio.toFixed(5)})`;

    return {
        width: unit(cue.width / cue.height),
        backgroundImage: `url(${cue.url})`,
        backgroundSize: `${unit((SPRITE_COLUMNS * cue.width) / cue.height)} auto`,
        backgroundPosition: `${unit(-cue.x / cue.height)} ${unit(-cue.y / cue.height)}`,
    };
};

const Lane: React.FC<{
    reel: HeroReel;
    index: number;
    onPoint: () => void;
}> = ({ reel, index, onPoint }) => {
    const { data: cues } = useSpriteCues(reel.spriteVttUrl);
    const frames = useMemo(() => sample(cues ?? [], MAX_FRAMES), [cues]);
    const sheets = useMemo(() => [...new Set(frames.map((cue) => cue.url))], [frames]);
    const ready = useSheetsLoaded(sheets) && frames.length > 0;

    const stillFrame =
        reel.atMs === null
            ? -1
            : frames.findIndex((cue, i) => {
                  const next = frames[i + 1];

                  return cue.startMs <= reel.atMs! && (!next || next.startMs > reel.atMs!);
              });

    // The strip's width at the nominal height, in px: what one pass has to travel.
    const travel = frames.reduce(
        (sum, cue) => sum + (cue.width / cue.height) * NOMINAL_HEIGHT + 4,
        0
    );
    const seconds = travel / (PX_PER_SECOND * SPEED_FACTORS[index % SPEED_FACTORS.length]);

    // Drawn twice, so a strip moved by exactly half its width lands where it began.
    const strip = [...frames, ...frames];

    return (
        <div className={classes.lane} data-ready={ready || undefined} onMouseEnter={onPoint}>
            <div
                className={classes.strip}
                data-reverse={index % 2 === 1 || undefined}
                style={{ animationDuration: `${Math.max(30, seconds).toFixed(1)}s` }}
            >
                {strip.map((cue, i) => (
                    <Link
                        key={i}
                        href={`/media/${reel.item.id}?at=${Math.round(cue.startMs)}`}
                        prefetch={false}
                        // The copy's Play is the way in by keyboard; two hundred tab stops in
                        // a moving strip would be none at all.
                        tabIndex={-1}
                        aria-hidden
                        className={classes.frame}
                        data-still={i % frames.length === stillFrame || undefined}
                        style={frameStyle(cue)}
                        onClick={rememberReturn}
                    />
                ))}
            </div>
        </div>
    );
};

export const HeroReels: React.FC<{ reels: HeroReel[] }> = ({ reels }) => {
    const [active, setActive] = useState(0);
    const [onScreen, setOnScreen] = useState(true);
    const box = useRef<HTMLDivElement>(null);

    // Strips scrolled out of sight stop moving rather than keep the compositor busy.
    useEffect(() => {
        const element = box.current;

        if (!element) return;

        const observer = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting));

        observer.observe(element);

        return () => observer.disconnect();
    }, []);

    const reel = reels[active] ?? reels[0];
    const { item, atMs } = reel;
    const facts = [
        reel.stillLabel,
        atMs === null ? null : `still at ${formatTimecode(atMs)}`,
        item.durationMs ? formatTimecode(item.durationMs) : null,
        item.height ? `${item.height}p` : null,
    ].filter(Boolean);

    return (
        <Box
            ref={box}
            className={`${classes.bleed} ${classes.reels}`}
            data-paused={!onScreen || undefined}
        >
            <div className={classes.lanes}>
                {reels.map((each, index) => (
                    <Lane
                        key={each.item.id}
                        reel={each}
                        index={index}
                        onPoint={() => setActive(index)}
                    />
                ))}
            </div>

            <Box className={classes.reelsCopy}>
                {/* Keyed, so a change of film fades the words in rather than swapping them. */}
                <Box key={item.id} className={classes.reelsCopyInner}>
                    <Text className={classes.eyebrow}>
                        {atMs === null ? "Something else" : "Your still"}
                    </Text>
                    <h1 className={classes.heroTitle}>{item.title}</h1>
                    {facts.length > 0 && (
                        <Text className={classes.heroLine}>{facts.join(" · ")}</Text>
                    )}
                    <Box>
                        <Button
                            component={Link}
                            href={`/media/${item.id}${atMs === null ? "" : `?at=${Math.round(atMs)}`}`}
                            color="brass"
                            size="md"
                            onClick={rememberReturn}
                        >
                            Play
                        </Button>
                    </Box>
                </Box>
            </Box>
        </Box>
    );
};
