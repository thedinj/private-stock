"use client";

import { Text } from "@mantine/core";

import type { TagBrowseRow, TagBrowseSort } from "@private-stock/core";

/**
 * Why this tag is where it is in the list: what the order is by, where the row does not already
 * say (§6 "Tags"). The counts and the name are on every row.
 */

/** SQLite's UTC timestamp, as a local day. */
export const tagDay = (value: string): string =>
    new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`).toLocaleDateString(
        undefined,
        { day: "numeric", month: "short", year: "numeric" }
    );

const factOf = (row: TagBrowseRow, sort: TagBrowseSort): string | null => {
    switch (sort) {
        case "rating":
            return row.averageRating === null ? null : `${row.averageRating.toFixed(1)}★ average`;
        case "recent":
            return row.lastTaggedAt && `Tagged ${tagDay(row.lastTaggedAt)}`;
        case "created":
            return `Created ${tagDay(row.createdAt)}`;
        case "count":
        case "photos":
        case "clips":
        // Said by the row's own keyword fact, and by a keyword's counts.
        case "keywordItems":
        case "keywordShare":
        case "reach":
        case "name":
        case "random":
            return null;
    }
};

export const TagSortFact: React.FC<{ row: TagBrowseRow; sort: TagBrowseSort }> = ({
    row,
    sort,
}) => {
    const fact = factOf(row, sort);

    return fact ? (
        <Text size="xs" c="brass.4">
            {fact}
        </Text>
    ) : null;
};
