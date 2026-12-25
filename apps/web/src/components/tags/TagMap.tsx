"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Box, Text, UnstyledButton } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";

import type { TagMapPoint } from "@private-stock/core";

import type { TagBrowseView } from "@/lib/tagBrowseView";

import classes from "./TagMap.module.scss";
import { averageText } from "./tagFigures";
import { TagMark } from "./TagMark";
import { type ScatterPoint, TagScatter } from "./TagScatter";

/**
 * A facet as a map (§6 "Tags: five views"): every tag the filters leave, placed by how much of it
 * there is across and by the viewer's average of it up, with the tags that have no average yet
 * waiting in a tray beneath. Drawn by `TagScatter`, as the Insights taste quadrant is.
 *
 * Two corners ask the questions the view is for -- loved but too little of, plenty but seldom
 * loved -- and pressing one is not a filter of its own: it sets "Your average" and "How many
 * videos" in the filters, where it is read and undone like any other.
 */

interface TagMapProps {
    points: TagMapPoint[];
    /** Every tag the filters leave; more than `points` when the map was capped. */
    total: number;
    seed: number;
    onChange: (patch: Partial<TagBrowseView>) => void;
}

type MapDot = ScatterPoint & { average: number | null };

const STARS = {
    min: 1,
    max: 5,
    ticks: [1, 2, 3, 4, 5].map((stars) => ({ value: stars, label: `${stars}★` })),
};
// At least a hundred across, so the corners sit where they say on a small facet too.
const ACROSS = { atLeast: 100 };

export const TagMap: React.FC<TagMapProps> = ({ points, total, seed, onChange }) => {
    const router = useRouter();
    const narrow = useMediaQuery("(max-width: 48em)");
    const [hovered, setHovered] = useState<string | null>(null);
    const height = narrow ? 340 : 460;
    const dots = useMemo<MapDot[]>(
        () =>
            points.map((point) => ({
                id: point.id,
                name: point.name,
                videos: point.videoCount,
                value: point.averageRating,
                average: point.averageRating,
                favorite: point.favorite,
            })),
        [points]
    );

    return (
        <Box className={classes.map}>
            <TagScatter
                points={dots}
                height={height}
                values={STARS}
                across={ACROSS}
                label={`${points.length.toLocaleString()} tags by how many videos and your average`}
                describe={(dot) =>
                    `${dot.name}: ${dot.videos.toLocaleString()} videos, ${averageText(dot.average)}`
                }
                active={hovered}
                onHover={(dot) => setHovered(dot?.id ?? null)}
                onPick={(dot) => router.push(`/tags/${dot.id}?seed=${seed}`)}
                tray="No average yet"
                underlay={({ x, y, left, right }) => (
                    // The two corners the map is for, faintly lit.
                    <>
                        <rect
                            x={left}
                            y={y(5)}
                            width={x(9) - left}
                            height={y(4) - y(5)}
                            className={classes.corner}
                        />
                        <rect
                            x={x(50)}
                            y={y(3)}
                            width={right - x(50)}
                            height={y(1) - y(3)}
                            className={classes.corner}
                        />
                    </>
                )}
                overlay={({ left, top, bottom }) => (
                    <>
                        <UnstyledButton
                            className={classes.cornerButton}
                            style={{ left: left + 8, top: top + 6 }}
                            onClick={() => onChange({ rating: ["high"], size: ["one", "few"] })}
                        >
                            Loved, too little of
                        </UnstyledButton>
                        <UnstyledButton
                            className={classes.cornerButton}
                            style={{ right: 24, top: bottom - 36 }}
                            onClick={() => onChange({ size: ["many"], rating: ["low", "none"] })}
                        >
                            Plenty, seldom loved
                        </UnstyledButton>
                    </>
                )}
                callout={(dot) => (
                    <>
                        <Text size="sm" className={classes.calloutName}>
                            <TagMark tagId={dot.id} favorite={dot.favorite} /> {dot.name}
                        </Text>
                        <Text size="xs" c="dimmed">
                            {dot.videos.toLocaleString()} videos · {averageText(dot.average)}
                        </Text>
                    </>
                )}
            />

            {total > points.length && (
                <Text size="xs" c="dimmed">
                    The {points.length.toLocaleString()} with the most videos, of{" "}
                    {total.toLocaleString()}. A search or a filter shows the rest.
                </Text>
            )}
        </Box>
    );
};
