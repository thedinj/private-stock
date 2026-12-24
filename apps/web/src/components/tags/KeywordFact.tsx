"use client";

import Link from "next/link";
import { Anchor, Text } from "@mantine/core";

import type { TagBrowseRow } from "@private-stock/core";

import { itemsOf, togetherHref } from "@/lib/tagBrowseView";

/**
 * What a row has of the one keyword its list is filtered by (§6 "Keywords, on them and on their
 * videos"): whether it is on them, and on how many of their items, which open as a grid. "Tagged
 * on", since the rest may only never have been keyworded.
 */
export const itemsText = (row: TagBrowseRow, items: number): string =>
    `${items.toLocaleString()} of ${(row.videoCount + row.imageCount).toLocaleString()}`;

export const KeywordFact: React.FC<{ row: TagBrowseRow; keywordId: string | null }> = ({
    row,
    keywordId,
}) => {
    if (!row.picked || !keywordId) return null;

    const { onThem, items } = row.picked;

    return (
        <Text size="xs" c="brass.4">
            {onThem && "On them"}
            {onThem && items > 0 && " · "}
            {items > 0 && (
                <Anchor
                    component={Link}
                    inherit
                    href={togetherHref(row.tag.id, keywordId, itemsOf(row))}
                >
                    {onThem ? "tagged on " : "Tagged on "}
                    {itemsText(row, items)}
                </Anchor>
            )}
        </Text>
    );
};
