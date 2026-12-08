"use client";

import Link from "next/link";
import {
    ActionIcon,
    Anchor,
    Badge,
    Box,
    Checkbox,
    Group,
    Paper,
    Popover,
    Stack,
    Text,
    UnstyledButton,
} from "@mantine/core";

import type { Clip } from "@private-stock/core";

import gridClasses from "@/components/library/TileGrid.module.scss";
import { PlayGlyph } from "@/components/media/Glyph";
import type { TileShape } from "@/lib/arrangement";
import { rememberReturn } from "@/lib/returnTo";

import { ClipQuickTags } from "./ClipQuickTags";
import { ClipTagLine } from "./ClipTagLine";
import { ClipThumb } from "./ClipThumb";

/**
 * One clip on the browser's wall (§14d).
 *
 * A card rather than a row, because a clip is a **picture of a moment**: the thumbnail is the part
 * anybody recognises it by, and a row gives that the least space while spending the most on
 * horizontal rules. The wall also reads at a glance the way a shelf of reels does, which is what
 * makes forty of them something you can scan rather than read.
 *
 * Everything that is not the picture sits on it. The running time and the speed go in the corner
 * the way they do on any video thumbnail, and the checkbox in the other — so the card below the
 * picture carries only the things that are words: what this clip is, how it is tagged, and what
 * it came from.
 */

const formatRun = (ms: number): string => {
    const total = Math.round(ms / 1000);
    const minutes = Math.floor(total / 60);

    return minutes > 0 ? `${minutes}:${String(total % 60).padStart(2, "0")}` : `${total}s`;
};

interface ClipCardProps {
    clip: Clip;
    selected: boolean;
    onToggle: () => void;
    /** Watch it, on its page (`/clips/:id`). */
    onPlay: () => void;
    /** Hidden when the wall is already grouped by item, where it would be on every card. */
    showSource?: boolean;
    /**
     * A square picture, or the library tile's 16:9 -- among the library's own tiles on the All
     * tab, a taller card would leave every row it is in ragged.
     */
    square?: boolean;
    /** The box its picture fills, in a grid that is not Even (§14b, "Arrangements"). */
    shape?: TileShape;
    /** On the wall: the picture alone, its name over it. */
    wall?: boolean;
}

/**
 * The card's tag line, as the way to change them (§14d "Tagging clips").
 *
 * The rest of the card ticks it, which is what the wall is for; this one line opens a small
 * editor over the card instead, so fixing one clip's tags does not mean ticking it, opening a
 * dialogue that can only add, and unticking it again. Nothing it does reaches the card's
 * click: React carries a portal's events up the tree it was rendered from, so the dropdown
 * stops them itself.
 *
 * 44px high, the touch target, for the line a finger aims at.
 */
const ClipTagButton: React.FC<{ clip: Clip }> = ({ clip }) => (
    // The stop is on a wrapper: `Popover.Target` replaces its child's own click handler with its
    // toggle, so a stop on the button never ran and the card behind it was ticked as well.
    <Box onClick={(event) => event.stopPropagation()}>
        <Popover position="bottom" width={300} shadow="md" withinPortal trapFocus>
            <Popover.Target>
                <UnstyledButton
                    onClick={(event) => event.stopPropagation()}
                    aria-label={`Tags on ${clip.label ?? "this clip"}`}
                    mih={44}
                    style={{ display: "flex", alignItems: "center", minWidth: 0 }}
                >
                    {clip.tags.length > 0 ? (
                        <Text size="xs" c="dimmed" lineClamp={1} td="underline dotted">
                            {clip.tags.map((tag) => tag.name).join(" · ")}
                        </Text>
                    ) : (
                        <Text size="xs" c="dimmed">
                            + Add tags
                        </Text>
                    )}
                </UnstyledButton>
            </Popover.Target>
            <Popover.Dropdown onClick={(event) => event.stopPropagation()}>
                <ClipQuickTags clip={clip} />
            </Popover.Dropdown>
        </Popover>
    </Box>
);

export const ClipCard: React.FC<ClipCardProps> = ({
    clip,
    selected,
    onToggle,
    onPlay,
    showSource = true,
    square = true,
    shape,
    wall = false,
}) => (
    <Paper
        withBorder
        radius="sm"
        p={wall ? 0 : 6}
        // Not for a click on the link to the item, which opens it. That link used to stop its
        // click from reaching here, which also stopped it reaching the page turn's listener
        // (`PageTurn`) -- the listener reads a stopped click as a cancelled one, so the link
        // did nothing at all.
        onClick={(event) => {
            if (event.target instanceof Element && event.target.closest("a")) return;
            onToggle();
        }}
        style={{
            cursor: "pointer",
            overflow: wall ? "hidden" : undefined,
            // The whole card is the target: a checkbox is a small thing to hit forty times.
            borderColor: selected ? "var(--mantine-color-brass-5)" : undefined,
        }}
    >
        <Stack gap={6} h={wall ? "100%" : undefined}>
            <ClipThumb clip={clip} square={square} shape={shape}>
                {/*
                 * Always drawn, not only on hover: selecting is what this page is *for*, and a
                 * control that appears when the pointer finds it is a control nobody discovers on
                 * a touchscreen.
                 *
                 * On its own scrim, like the running time opposite. A frame can be any colour —
                 * these are bright cartoon greens and pinks — and an unchecked box is a thin
                 * outline that simply disappears against half of them.
                 */}
                <Box
                    style={{
                        position: "absolute",
                        top: 5,
                        left: 5,
                        display: "flex",
                        background: "rgba(0, 0, 0, 0.55)",
                        borderRadius: 4,
                        padding: 3,
                    }}
                >
                    <Checkbox
                        checked={selected}
                        onChange={onToggle}
                        onClick={(event) => event.stopPropagation()}
                        aria-label={`Select ${clip.label ?? "clip"}`}
                        size="xs"
                    />
                </Box>

                {/*
                 * Watching, in the corner opposite the checkbox. The rest of the card already
                 * means "pick this", which is what the page is for, so playing has to be a
                 * control of its own -- and one drawn always, for the same touchscreen reason as
                 * the checkbox.
                 */}
                <ActionIcon
                    variant="filled"
                    color="dark"
                    size={30}
                    radius="xl"
                    onClick={(event) => {
                        event.stopPropagation();
                        onPlay();
                    }}
                    aria-label={`Play ${clip.label ?? "clip"}`}
                    style={{
                        position: "absolute",
                        top: 5,
                        right: 5,
                        background: "rgba(0, 0, 0, 0.55)",
                    }}
                >
                    <PlayGlyph size={16} />
                </ActionIcon>

                {/* Your stars and heart, in the corner the library's tiles keep them in. */}
                {(clip.rating !== null || clip.favorite) && (
                    <Group
                        gap={4}
                        wrap="nowrap"
                        style={{
                            position: "absolute",
                            left: 6,
                            bottom: "calc(6px + var(--wall-caption, 0px))",
                        }}
                    >
                        {clip.rating !== null && (
                            <Badge size="xs" variant="filled" color="dark">
                                ★ {clip.rating}
                            </Badge>
                        )}
                        {clip.favorite && (
                            <Badge
                                size="xs"
                                variant="filled"
                                color="oxblood"
                                aria-label="Favourite"
                            >
                                ♥
                            </Badge>
                        )}
                    </Group>
                )}

                <Group
                    gap={4}
                    wrap="nowrap"
                    style={{
                        position: "absolute",
                        right: 6,
                        bottom: "calc(6px + var(--wall-caption, 0px))",
                    }}
                >
                    {clip.speed !== null && (
                        <Badge size="xs" variant="filled" color="brass">
                            {clip.speed}×
                        </Badge>
                    )}
                    <Box
                        style={{
                            background: "rgba(0, 0, 0, 0.72)",
                            borderRadius: 3,
                            padding: "1px 5px",
                        }}
                    >
                        <Text size="xs" c="white" fw={600} lh={1.4}>
                            {formatRun(clip.runMs)}
                        </Text>
                    </Box>
                </Group>
            </ClipThumb>

            <Stack gap={0} className={wall ? gridClasses.wallCaption : undefined}>
                <Group gap={6} wrap="nowrap" justify="space-between">
                    <Text size="xs" fw={600} lineClamp={1}>
                        {clip.label ?? formatRun(clip.runMs)}
                    </Text>
                    {/* The whole reason a clip is worth keeping track of, so it stays a word
                        rather than becoming another pill on the picture. */}
                    {clip.reelCount > 0 && (
                        <Text size="xs" c="dimmed" style={{ whiteSpace: "nowrap" }}>
                            in {clip.reelCount}
                        </Text>
                    )}
                </Group>

                {clip.mine && !wall ? (
                    <ClipTagButton clip={clip} />
                ) : (
                    <ClipTagLine tags={clip.tags} />
                )}

                {showSource && (
                    <Anchor
                        component={Link}
                        href={`/media/${clip.mediaId}`}
                        c="dimmed"
                        size="xs"
                        lineClamp={1}
                        onClick={rememberReturn}
                    >
                        {clip.mediaTitle}
                    </Anchor>
                )}
            </Stack>
        </Stack>
    </Paper>
);
