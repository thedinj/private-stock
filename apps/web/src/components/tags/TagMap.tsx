"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Box, Text, UnstyledButton } from "@mantine/core";
import { useElementSize, useMediaQuery } from "@mantine/hooks";

import type { TagMapPoint } from "@private-stock/core";

import type { TagBrowseView } from "@/lib/tagBrowseView";

import classes from "./TagMap.module.scss";
import { averageText } from "./tagFigures";

/**
 * A facet as a map (§6 "Tags: five views"): every tag the filters leave, placed by how much of it
 * there is across and by the viewer's average of it up, with the tags that have no average yet
 * waiting in a tray beneath.
 *
 * Two corners ask the questions the view is for -- loved but too little of, plenty but seldom
 * loved -- and pressing one is not a filter of its own: it sets "Your average" and "How many
 * videos" in the column, where it is read and undone like any other.
 *
 * Videos across on a log scale, since a facet runs from one video to a thousand; a tag of photos
 * alone sits on the left edge. Each dot is nudged a little by its id so a hundred tags of one
 * video and no rating are a cloud rather than one dot.
 */

interface TagMapProps {
    points: TagMapPoint[];
    /** Every tag the filters leave; more than `points` when the map was capped. */
    total: number;
    seed: number;
    onChange: (patch: Partial<TagBrowseView>) => void;
}

const PAD = { left: 40, right: 16, top: 16, bottom: 28 };
const TRAY = 56;

/** A small fixed offset from an id, so equal figures spread into a cloud the same way each time. */
const nudge = (id: string): [number, number] => {
    let hash = 2166136261;

    for (let i = 0; i < id.length; i++) {
        hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
    }

    return [((hash & 0xff) / 255 - 0.5) * 10, (((hash >>> 8) & 0xff) / 255 - 0.5) * 8];
};

export const TagMap: React.FC<TagMapProps> = ({ points, total, seed, onChange }) => {
    const router = useRouter();
    const { ref, width } = useElementSize();
    const narrow = useMediaQuery("(max-width: 48em)");
    const [hovered, setHovered] = useState<TagMapPoint | null>(null);
    const height = narrow ? 340 : 460;
    const plotW = Math.max(0, width - PAD.left - PAD.right);
    const plotH = height - PAD.top - PAD.bottom;
    // At least a hundred across, so the corners sit where they say on a small facet too.
    const most = Math.max(100, ...points.map((point) => point.videoCount));
    const span = Math.log10(1 + most);
    const x = (videos: number) => PAD.left + (Math.log10(1 + videos) / span) * plotW;
    const y = (average: number) => PAD.top + ((5 - average) / 4) * plotH;
    const ticks = [1, 10, 100, 1000, 10000].filter((tick) => tick <= most);

    const placed = useMemo(
        () =>
            points.map((point) => {
                const [dx, dy] = nudge(point.id);

                return { point, dx, dy };
            }),
        [points]
    );
    const rated = placed.filter(({ point }) => point.averageRating !== null);
    const unrated = placed.filter(({ point }) => point.averageRating === null);
    const open = (point: TagMapPoint) => router.push(`/tags/${point.id}?seed=${seed}`);

    const dot = ({ point, dx, dy }: (typeof placed)[number], cy: number) => (
        <circle
            key={point.id}
            cx={x(point.videoCount) + dx}
            cy={cy + dy}
            r={point.favorite ? 5 : 4}
            className={classes.dot}
            data-favorite={point.favorite || undefined}
            data-hovered={hovered?.id === point.id || undefined}
            onMouseEnter={() => setHovered(point)}
            onMouseLeave={() => setHovered(null)}
            onClick={() => open(point)}
        >
            <title>{point.name}</title>
        </circle>
    );

    const hoveredAt = hovered && {
        left: x(hovered.videoCount),
        top: hovered.averageRating === null ? height + TRAY / 2 : y(hovered.averageRating),
    };

    return (
        <Box className={classes.map}>
            <Box ref={ref} className={classes.plot}>
                {width > 0 && (
                    <svg
                        width={width}
                        height={height + TRAY}
                        role="img"
                        aria-label={`${points.length.toLocaleString()} tags by how many videos and your average`}
                    >
                        {/* The two corners the map is for, faintly lit. */}
                        <rect
                            x={PAD.left}
                            y={y(5)}
                            width={x(9) - PAD.left}
                            height={y(4) - y(5)}
                            className={classes.corner}
                        />
                        <rect
                            x={x(50)}
                            y={y(3)}
                            width={PAD.left + plotW - x(50)}
                            height={y(1) - y(3)}
                            className={classes.corner}
                        />

                        {[1, 2, 3, 4, 5].map((stars) => (
                            <g key={stars}>
                                <line
                                    x1={PAD.left}
                                    x2={PAD.left + plotW}
                                    y1={y(stars)}
                                    y2={y(stars)}
                                    className={classes.rule}
                                />
                                <text
                                    x={PAD.left - 8}
                                    y={y(stars) + 4}
                                    className={classes.tick}
                                    textAnchor="end"
                                >
                                    {stars}★
                                </text>
                            </g>
                        ))}
                        {ticks.map((tick) => (
                            <text
                                key={tick}
                                x={x(tick)}
                                y={height - 8}
                                className={classes.tick}
                                textAnchor="middle"
                            >
                                {tick.toLocaleString()}
                            </text>
                        ))}
                        <text
                            x={PAD.left + plotW}
                            y={height + 20}
                            className={classes.axis}
                            textAnchor="end"
                        >
                            videos →
                        </text>

                        {/* The tray: tags with no average yet, by videos alone. */}
                        <line
                            x1={PAD.left}
                            x2={PAD.left + plotW}
                            y1={height + 4}
                            y2={height + 4}
                            className={classes.rule}
                        />
                        <text x={PAD.left} y={height + 20} className={classes.axis}>
                            No average yet · {unrated.length.toLocaleString()}
                        </text>

                        {rated.map((entry) => dot(entry, y(entry.point.averageRating!)))}
                        {unrated.map((entry) => dot(entry, height + TRAY / 2 + 8))}
                    </svg>
                )}

                {hovered && hoveredAt && (
                    <Box
                        className={classes.label}
                        style={{ left: hoveredAt.left, top: hoveredAt.top }}
                        aria-hidden
                    >
                        <Text size="sm" className={classes.labelName}>
                            {hovered.name}
                        </Text>
                        <Text size="xs" c="dimmed">
                            {hovered.videoCount.toLocaleString()} videos ·{" "}
                            {averageText(hovered.averageRating)}
                        </Text>
                    </Box>
                )}

                <UnstyledButton
                    className={classes.cornerButton}
                    data-place="loved"
                    style={{ left: PAD.left + 8, top: PAD.top + 6 }}
                    onClick={() => onChange({ rating: ["high"], size: ["one", "few"] })}
                >
                    Loved, too little of
                </UnstyledButton>
                <UnstyledButton
                    className={classes.cornerButton}
                    data-place="plenty"
                    style={{ right: PAD.right + 8, top: height - PAD.bottom - 36 }}
                    onClick={() => onChange({ size: ["many"], rating: ["low", "none"] })}
                >
                    Plenty, seldom loved
                </UnstyledButton>
            </Box>

            {total > points.length && (
                <Text size="xs" c="dimmed">
                    The {points.length.toLocaleString()} with the most videos, of{" "}
                    {total.toLocaleString()}. A search or a filter shows the rest.
                </Text>
            )}
        </Box>
    );
};
