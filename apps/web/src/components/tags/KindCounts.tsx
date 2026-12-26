"use client";

import Link from "next/link";
import { Group, Text } from "@mantine/core";

import { describedKinds, type TagBrowseRow } from "@private-stock/core";

import { facetLabel, facetLabelPlural } from "@/lib/facetLabels";
import { keywordListHref, tagClipsHref } from "@/lib/tagBrowseView";

import classes from "./KindCounts.module.scss";

/**
 * "34 videos · 212 photos", each half a way straight into the grid of just those.
 *
 * The shortest path to what somebody came to a person's row for. A kind with none is left
 * out rather than shown as "0 photos": it cannot be clicked into, and it is not news.
 */

interface KindCountsProps {
    tagId: string;
    videoCount: number;
    imageCount: number;
    /** Your clips, by their own tags or their video's (§14e): a way into the Clips tab, after the items. */
    clipCount?: number;
    /** For a keyword, the performers and sources that have it, on them or on their items (§6). */
    reach?: TagBrowseRow["reach"];
    size?: "sm" | "lg";
}

const plural = (count: number, one: string, many: string): string =>
    `${count.toLocaleString()} ${count === 1 ? one : many}`;

export const KindCounts: React.FC<KindCountsProps> = ({
    tagId,
    videoCount,
    imageCount,
    clipCount = 0,
    reach,
    size = "sm",
}) => {
    const href = (kind: "video" | "image") =>
        `/?view=grid&tags=${encodeURIComponent(tagId)}&kind=${kind}`;

    const parts = [
        videoCount > 0 && (
            <Link key="video" href={href("video")} className={classes.count} data-size={size}>
                {plural(videoCount, "video", "videos")}
            </Link>
        ),
        imageCount > 0 && (
            <Link key="image" href={href("image")} className={classes.count} data-size={size}>
                {plural(imageCount, "photo", "photos")}
            </Link>
        ),
        clipCount > 0 && (
            <Link key="clip" href={tagClipsHref(tagId)} className={classes.count} data-size={size}>
                {plural(clipCount, "clip", "clips")}
            </Link>
        ),
        ...describedKinds.map(
            (kind) =>
                (reach?.[kind] ?? 0) > 0 && (
                    <Link
                        key={kind}
                        href={keywordListHref(kind, tagId, "anywhere")}
                        className={classes.count}
                        data-size={size}
                    >
                        {plural(
                            reach?.[kind] ?? 0,
                            facetLabel(kind).toLowerCase(),
                            facetLabelPlural(kind).toLowerCase()
                        )}
                    </Link>
                )
        ),
    ].filter(Boolean);

    return (
        <Group gap={8} wrap="wrap" className={classes.counts}>
            {parts.map((part, index) => (
                <Group key={index} gap={8} wrap="nowrap">
                    {index > 0 && (
                        <Text span c="dimmed" size="xs" aria-hidden>
                            ·
                        </Text>
                    )}
                    {part}
                </Group>
            ))}
        </Group>
    );
};
