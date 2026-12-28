"use client";

import { Popover, Stack, Text, UnstyledButton } from "@mantine/core";

import { useRoomRatings } from "@/lib/api/tags";

import { RatingHistogram } from "./RatingHistogram";
import classes from "./TagRatingLine.module.scss";

/**
 * The viewer's ratings of a tag's videos, in one line: the shape, the average and how many
 * (§6 "A tag's ratings"). Pressing it opens the full histogram, whose columns are links.
 */
interface TagRatingLineProps {
    /** Ratings at 1★ to 5★. */
    counts: number[];
    rated: number;
    average: number | null;
    videoCount: number;
    /** Where a column leads, by its stars. */
    href: (stars: number) => string;
}

/** Mounted only once opened, which is when the room's ratings are wanted. */
const Histogram: React.FC<Omit<TagRatingLineProps, "average">> = ({
    counts,
    rated,
    videoCount,
    href,
}) => {
    const { data: room } = useRoomRatings();

    return (
        <Stack gap="xs">
            <RatingHistogram counts={counts} room={room?.counts} href={href} />
            <Text size="xs" c="dimmed">
                {rated.toLocaleString()} of {videoCount.toLocaleString()} rated
                {typeof room?.average === "number" && ` · your usual ${room.average.toFixed(1)}★`}
            </Text>
        </Stack>
    );
};

export const TagRatingLine: React.FC<TagRatingLineProps> = ({
    counts,
    rated,
    average,
    videoCount,
    href,
}) => {
    const tallest = Math.max(...counts, 1);
    const words = `${average === null ? "—" : average.toFixed(1)}★ avg · ${rated.toLocaleString()} rated`;

    return (
        <Popover position="bottom" shadow="md" width={260} withinPortal trapFocus returnFocus>
            <Popover.Target>
                <UnstyledButton className={classes.line} aria-label={`Your ratings: ${words}`}>
                    <span className={classes.bars} aria-hidden>
                        {counts.map((count, index) => (
                            <span key={index} style={{ height: `${(count / tallest) * 100}%` }} />
                        ))}
                    </span>
                    {words}
                </UnstyledButton>
            </Popover.Target>
            <Popover.Dropdown>
                <Histogram counts={counts} rated={rated} videoCount={videoCount} href={href} />
            </Popover.Dropdown>
        </Popover>
    );
};
