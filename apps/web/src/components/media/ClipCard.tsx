"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge, Box, Card, Checkbox, Group, Text } from "@mantine/core";

import type { Clip } from "@private-stock/core";

import gridClasses from "@/components/library/TileGrid.module.scss";
import { HeartGlyph, OpenGlyph } from "@/components/media/Glyph";
import { ReleasingVideo } from "@/components/media/ReleasingVideo";
import tileClasses from "@/components/MediaTile.module.scss";
import { MiddleEllipsis } from "@/components/MiddleEllipsis";
import type { TileShape } from "@/lib/arrangement";
import { rememberReturn } from "@/lib/returnTo";
import { formatTimecode } from "@/lib/timecode";
import { useHoverIntent, useTilePreview } from "@/lib/useTilePreview";

import classes from "./ClipCard.module.scss";
import { ClipThumb } from "./ClipThumb";

/**
 * One clip on a grid: the Clips tab, the All tab, a tag page's "Your clips" (§14e "A clip's
 * tile").
 *
 * **A video tile's twin** (2026-12-18). It was a card for making reels -- a click ticked it, a
 * play button in the corner watched it, a tag editor sat under every picture -- and the page it
 * lives on is mostly for watching. So it behaves as the library's `MediaTile` does: the tile is a
 * link to the clip's page, the checkbox shows on hover (and stays once ticked), the details are
 * over the picture on hover, and its look is the video tile's own stylesheet.
 *
 * **Its preview is its own stretch** of the video, not the item's preview file: the original (or
 * its rendition) from the in point, muted, looping back at the out point at the clip's speed.
 * Played when Previews has it on screen, or on hover, under the same decoder budget as every
 * other tile. A file the browser cannot play as it stands -- MPEG-TS, a rendition not made yet --
 * fails to load and the tile keeps its still.
 *
 * Top right is the way into the whole video, at the in point: where the video tile keeps its
 * contact sheet.
 */

const formatRun = (ms: number): string => {
    const total = Math.round(ms / 1000);
    const minutes = Math.floor(total / 60);

    return minutes > 0 ? `${minutes}:${String(total % 60).padStart(2, "0")}` : `${total}s`;
};

/** The video's own timeline, which a rendition shares with the original. */
const streamUrl = (clip: Clip): string =>
    `/api/media/${encodeURIComponent(clip.mediaId)}/stream#t=${clip.startMs / 1000}`;

interface ClipCardProps {
    clip: Clip;
    /** The clip's page (`clipHref`), carrying the run it was opened from. */
    href: string;
    /** Previews: plays its stretch while on screen. Otherwise only on hover. */
    gallery: boolean;
    /** Absent where nothing is ticked, as on a tag page's shelf. */
    selected?: boolean;
    /** Ticking it; with Shift, the run from the last one ticked. */
    onToggle?: (shiftKey: boolean) => void;
    /** The box its picture fills, in a grid that is not Even (§14b, "Arrangements"). */
    shape?: TileShape;
    /** On the wall: the picture alone, its name over it. */
    wall?: boolean;
}

export const ClipCard: React.FC<ClipCardProps> = ({
    clip,
    href,
    gallery,
    selected = false,
    onToggle,
    shape,
    wall = false,
}) => {
    const router = useRouter();
    const [onScreen, setOnScreen] = useState(false);
    const [unplayable, setUnplayable] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);

    const { hovered, onEnter, onLeave } = useHoverIntent();
    const { mayPlay, playing, videoRef, onPlaying } = useTilePreview(
        unplayable ? null : streamUrl(clip),
        hovered,
        gallery && onScreen
    );

    // Only in Previews, as on the video tile: in the grid nothing plays until it is pointed at.
    useEffect(() => {
        if (!gallery || !containerRef.current || typeof IntersectionObserver === "undefined") {
            return;
        }

        const element = containerRef.current;
        const observer = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting), {
            threshold: 0.5,
        });

        observer.observe(element);

        return () => observer.disconnect();
    }, [gallery]);

    const startS = clip.startMs / 1000;
    const endS = clip.endMs / 1000;

    /** At the clip's speed, from its in point -- the fragment is a hint some sources ignore. */
    const onLoadedMetadata = (event: React.SyntheticEvent<HTMLVideoElement>) => {
        const video = event.currentTarget;

        video.playbackRate = clip.speed ?? 1;
        if (video.currentTime < startS - 0.5 || video.currentTime >= endS) {
            video.currentTime = startS;
        }
    };

    /** Round again at the out point. `loop` would run on to the end of the file. */
    const onTimeUpdate = (event: React.SyntheticEvent<HTMLVideoElement>) => {
        const video = event.currentTarget;

        if (video.currentTime >= endS) {
            video.currentTime = startS;
        }
    };

    const openVideo = (event: React.MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        rememberReturn();
        router.push(`/media/${encodeURIComponent(clip.mediaId)}?at=${clip.startMs}`);
    };

    const title = clip.label ?? clip.mediaTitle;
    // Under a name, what it is a piece of; under the video's own title, where in it.
    const byline = clip.label ? clip.mediaTitle : `at ${formatTimecode(clip.startMs)}`;

    return (
        <Card
            component={Link}
            prefetch={false}
            href={href}
            className={tileClasses.tile}
            padding={0}
            radius="sm"
            data-clip-id={clip.id}
            onClick={rememberReturn}
            onMouseEnter={onEnter}
            onMouseLeave={onLeave}
            onFocus={onEnter}
            onBlur={onLeave}
            style={wall ? { height: "100%" } : undefined}
        >
            <Box ref={containerRef} style={wall ? { height: "100%" } : undefined}>
                <ClipThumb clip={clip} shape={shape}>
                    {mayPlay && !unplayable && (
                        <ReleasingVideo
                            ref={videoRef}
                            src={streamUrl(clip)}
                            className={tileClasses.preview}
                            muted
                            playsInline
                            preload="none"
                            aria-hidden
                            onLoadedMetadata={onLoadedMetadata}
                            onTimeUpdate={onTimeUpdate}
                            onPlaying={onPlaying}
                            onError={() => setUnplayable(true)}
                            style={{ opacity: playing ? 1 : 0 }}
                        />
                    )}

                    <Group gap={4} wrap="nowrap" className={tileClasses.duration}>
                        {clip.speed !== null && (
                            <Badge size="sm" variant="filled" color="brass">
                                {clip.speed}×
                            </Badge>
                        )}
                        <Badge size="sm" variant="filled" color="dark">
                            {formatRun(clip.runMs)}
                        </Badge>
                    </Group>

                    {clip.rating !== null && (
                        <Badge
                            className={tileClasses.rating}
                            size="sm"
                            variant="filled"
                            color="dark"
                        >
                            <span className={tileClasses.stars}>{"★".repeat(clip.rating)}</span>
                        </Badge>
                    )}

                    {clip.favorite && (
                        <Badge
                            className={tileClasses.favorite}
                            size="sm"
                            variant="filled"
                            color="oxblood"
                            aria-label="Favourite"
                        >
                            <HeartGlyph size={10} />
                        </Badge>
                    )}

                    {/* Into the whole video at the in point. Stops the click reaching the
                        clip's link; out of the tab order, as the contact sheet's button is. */}
                    <Box
                        component="span"
                        role="button"
                        tabIndex={-1}
                        className={tileClasses.sheet}
                        data-below={clip.favorite ? "true" : undefined}
                        aria-label="Open the video here"
                        title={`Open the video at ${formatTimecode(clip.startMs)}`}
                        onClick={openVideo}
                    >
                        <OpenGlyph size={16} />
                    </Box>

                    {onToggle && (
                        <Box
                            className={tileClasses.check}
                            data-active={selected ? "true" : undefined}
                            onClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                onToggle(event.shiftKey);
                            }}
                        >
                            <Checkbox
                                checked={selected}
                                color="brass"
                                size="sm"
                                tabIndex={-1}
                                readOnly
                                aria-label={selected ? "Deselect" : "Select"}
                            />
                        </Box>
                    )}

                    {/* The tags, over the picture on hover, as the video tile's are. */}
                    {clip.tags.length > 0 && (
                        <Box className={tileClasses.hoverInfo}>
                            {clip.tags.map((tag) => (
                                <Text key={tag.tagId} size="xs" className={tileClasses.tag}>
                                    {tag.name}
                                </Text>
                            ))}
                        </Box>
                    )}
                </ClipThumb>
            </Box>

            <Box className={wall ? gridClasses.wallCaption : tileClasses.caption}>
                <MiddleEllipsis text={title} size="sm" fw={500} className={tileClasses.title} />
                <Group gap={6} mt={2} wrap="nowrap" className={tileClasses.meta}>
                    <Text size="xs" c="oak.3" className={tileClasses.byline}>
                        {byline}
                    </Text>
                    {/* The whole reason a clip is worth keeping track of: have I used it yet. */}
                    {clip.reelCount > 0 && (
                        <Text size="xs" c="dimmed" ml="auto" className={classes.reels}>
                            in {clip.reelCount}
                        </Text>
                    )}
                </Group>
            </Box>
        </Card>
    );
};
