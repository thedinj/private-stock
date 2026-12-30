"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { ActionIcon, Box, Button, Center, Drawer, Group, Loader, Text } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";

import type { MediaListItem } from "@private-stock/core";

import { FrameGrid } from "@/components/FrameGrid";
import { NextGlyph, OpenGlyph, PreviousGlyph } from "@/components/media/Glyph";
import { MiddleEllipsis } from "@/components/MiddleEllipsis";
import { useSpriteCues } from "@/lib/api/sprites";
import { rememberReturn } from "@/lib/returnTo";

import classes from "./SheetPeek.module.scss";

/**
 * A video's contact sheet, from the library (§14b "A tile's contact sheet").
 *
 * The viewer's own panel and grid (`FrameGrid`), opened on a tile without leaving the page --
 * by the tile's button or `g` over it, the viewer's key -- and walked through the page's videos
 * with `n` and `p`, the viewer's keys for the next and previous item, so a page of videos can be
 * read as sheets one after another. Not ← and →: inside the sheet they move between frames, and
 * in the viewer they seek. Enter opens the video, as it opens an item in the tasting.
 *
 * One sheet at a time: opening it fetches that video's track and sheets and nothing else, so a
 * page costs nothing until a sheet is asked for. A tap on a frame opens the video there.
 */

/** A track asked for by name, unversioned, as the gallery's skimming asks (`useTileScrub`). */
const vttUrl = (mediaId: string) => `/api/art/${mediaId}/spriteVtt`;

/** Not while typing, and not a chord: those are somebody else's. */
const ownKey = (event: KeyboardEvent): boolean => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return false;

    const target = event.target;

    return !(
        target instanceof HTMLElement &&
        (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
    );
};

/** A press made on a control, which answers Enter itself. */
const onControl = (target: EventTarget | null): boolean =>
    target instanceof HTMLElement &&
    target.closest("button, a[href], input, textarea, select, [role='button']") !== null;

/**
 * The tile the pointer is over, or else the one with the focus -- what `g` means "this one" by.
 * Read from the tiles' `data-media-id` rather than tracked per tile, so a grid of sixty does not
 * re-render as the pointer crosses it.
 */
const tileInQuestion = (): string | null => {
    const hovered = document.querySelector<HTMLElement>("[data-media-id]:hover");
    const focused =
        document.activeElement instanceof HTMLElement
            ? document.activeElement.closest<HTMLElement>("[data-media-id]")
            : null;

    return (hovered ?? focused)?.dataset.mediaId ?? null;
};

interface SheetPeekProps {
    /** The videos on the page, in its order: what `n` and `p` walk. */
    videos: MediaListItem[];
    /** The video whose sheet is open, or null. */
    openId: string | null;
    onOpenId: (mediaId: string | null) => void;
}

export const SheetPeek: React.FC<SheetPeekProps> = ({ videos, openId, onOpenId }) => {
    const router = useRouter();
    const portrait = useMediaQuery("(orientation: portrait) and (max-width: 48em)", false) ?? false;

    const index = openId === null ? -1 : videos.findIndex((video) => video.id === openId);
    const video = index >= 0 ? videos[index] : null;

    // A page turned or a filter changed under the panel: the video it showed is gone.
    useEffect(() => {
        if (openId !== null && index < 0) onOpenId(null);
    }, [openId, index, onOpenId]);

    const step = (by: number) => {
        const next = videos[index + by];

        if (next) onOpenId(next.id);
    };

    const open = (atMs: number | null) => {
        if (!video) return;

        rememberReturn();
        router.push(atMs === null ? `/media/${video.id}` : `/media/${video.id}?at=${atMs}`);
    };

    // Read by the listener, which is added once.
    const latest = useRef({ videos, openId, step, onOpenId, open });
    latest.current = { videos, openId, step, onOpenId, open };

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (!ownKey(event)) return;

            const { videos, openId, step, onOpenId, open } = latest.current;

            if (event.key === "g") {
                if (openId !== null) {
                    event.preventDefault();
                    onOpenId(null);

                    return;
                }

                // The video under the pointer or with the focus; with neither, the page's first.
                const id = tileInQuestion();
                const target = videos.find((candidate) => candidate.id === id) ?? videos[0] ?? null;

                if (target) {
                    event.preventDefault();
                    onOpenId(target.id);
                }

                return;
            }

            if (openId === null) return;

            if (event.key === "n" || event.key === "p") {
                event.preventDefault();
                step(event.key === "n" ? 1 : -1);

                return;
            }

            /*
             * Enter opens the video, as it opens the item in the tasting and the showcase. Not
             * over a control, which has its own Enter: a focused frame opens there (the grid keeps
             * that press to itself), and a step or the close button does what it says.
             */
            if (event.key === "Enter" && !onControl(event.target)) {
                event.preventDefault();
                open(null);
            }
        };

        window.addEventListener("keydown", onKeyDown);

        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    return (
        <Drawer
            opened={video !== null}
            onClose={() => onOpenId(null)}
            position={portrait ? "bottom" : "right"}
            size={portrait ? "70%" : 520}
            overlayProps={{ backgroundOpacity: 0.15 }}
            lockScroll={false}
            classNames={{
                content: classes.content,
                header: classes.bar,
                body: classes.body,
                title: classes.titleSlot,
            }}
            title={
                video && (
                    <Group gap="xs" wrap="nowrap" className={classes.header}>
                        <ActionIcon
                            variant="subtle"
                            color="gray"
                            disabled={index <= 0}
                            onClick={() => step(-1)}
                            aria-label="Previous video"
                            title="Previous video (p)"
                        >
                            <PreviousGlyph />
                        </ActionIcon>
                        <Box className={classes.name}>
                            <MiddleEllipsis text={video.title} size="sm" fw={600} />
                            <Text size="xs" c="dimmed">
                                {index + 1} of {videos.length} on this page
                            </Text>
                        </Box>
                        <ActionIcon
                            variant="subtle"
                            color="gray"
                            disabled={index >= videos.length - 1}
                            onClick={() => step(1)}
                            aria-label="Next video"
                            title="Next video (n)"
                        >
                            <NextGlyph />
                        </ActionIcon>
                    </Group>
                )
            }
        >
            {video && (
                <>
                    {/* Keyed, so each video's grid starts at its own top. */}
                    <Sheet key={video.id} mediaId={video.id} portrait={portrait} onPick={open} />
                    {/* Held at the foot of the pane, so it is there however far down the frames
                        have been scrolled. It takes the focus when the panel opens -- the first
                        control would otherwise, and that is Previous, which Enter would press. */}
                    <Group justify="center" className={classes.footer} tabIndex={-1} data-autofocus>
                        <Button
                            variant="default"
                            leftSection={<OpenGlyph size={16} />}
                            onClick={() => open(null)}
                            title="Open the video (Enter)"
                        >
                            Open the video
                        </Button>
                    </Group>
                </>
            )}
        </Drawer>
    );
};

/** The grid, or why there is none: the list cannot say in advance which videos have a sheet. */
const Sheet: React.FC<{ mediaId: string; portrait: boolean; onPick: (atMs: number) => void }> = ({
    mediaId,
    portrait,
    onPick,
}) => {
    const { data: cues, isLoading } = useSpriteCues(vttUrl(mediaId));

    if (isLoading) {
        return (
            <Center h={160}>
                <Loader color="brass" size="sm" />
            </Center>
        );
    }

    if (!cues || cues.length === 0) {
        return (
            <Text size="sm" c="dimmed" ta="center" py="xl" px="md">
                No contact sheet yet. It is made while the video is processed.
            </Text>
        );
    }

    return (
        <FrameGrid
            vttUrl={vttUrl(mediaId)}
            positionMs={null}
            clips={[]}
            captures={[]}
            onPick={onPick}
            minTilePx={portrait ? undefined : 112}
        />
    );
};
