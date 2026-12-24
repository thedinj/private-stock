"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { Box, Button, Center, Group, Loader, Stack, Text, Title } from "@mantine/core";

import {
    tagBrowseNaturalDirection,
    type SortDirection,
    type TagBrowseSort,
} from "@private-stock/core";

import { BROWSE_TOUCH_HEIGHT, useBrowseWide } from "@/components/browse/BrowseToolbar";
import { LoadFailed } from "@/components/LoadFailed";
import { useTagBrowse, type TagBrowseFilters } from "@/lib/api/tags";
import { settling } from "@/lib/settling";
import { pickedKeyword, TAG_GRID_LIMIT } from "@/lib/tagBrowseView";
import type { TagView } from "@/lib/tagView";

import { TagHang } from "./TagHang";
import { TagMosaicRow } from "./TagMosaicRow";
import { TagTable } from "./TagTable";
import { TagTile } from "./TagTile";
import tileClasses from "./TagTile.module.scss";

/**
 * One system's tags of one facet, in any view but the map, loaded while scrolling (§6 "Tags").
 *
 * Pages of thirty arrive as the end of the list comes into view, so a facet of a thousand
 * performers costs what is looked at rather than what exists. A button stands in for the
 * observer where there is none, and is also simply there for anybody who would rather click.
 */

interface TagBrowseListProps {
    /** What the list asks for. The page's filter panel asks the same, for its counts. */
    filters: TagBrowseFilters;
    view: Exclude<TagView, "map">;
    /** The page's order, set from the table's headings. */
    onSort: (sort: TagBrowseSort, direction: SortDirection | null) => void;
    curator: boolean;
    onDone: (message: string) => void;
    /** Whether any filter is on, which is what an empty list has to answer for. */
    filtered: boolean;
    /** What is asked is one the grid can show without a limit: favourites, or keywords. */
    unlimited: boolean;
    /** Favourites, or honors, is all that is asked. */
    onlyMark: "favorite" | "honored" | null;
    /** The library holding everything these tags are on. */
    gridHref: (tagIds: string[]) => string;
    /** A heading over the list, for a page that shows two systems one after the other. */
    heading?: string;
    /** Said when the list could hold nothing at all. Null hides the whole list. */
    empty: string | null;
}

export const TagBrowseList: React.FC<TagBrowseListProps> = ({
    filters,
    view,
    onSort,
    curator,
    onDone,
    filtered,
    unlimited,
    onlyMark,
    gridHref,
    heading,
    empty,
}) => {
    const { scope, sort, seed, search } = filters;
    const direction = filters.direction ?? tagBrowseNaturalDirection(sort);
    const query = useTagBrowse(filters);
    const keywordId = pickedKeyword(filters.keywords);
    const wide = useBrowseWide();
    const { fetchNextPage, hasNextPage, isFetchingNextPage } = query;
    const sentinel = useRef<HTMLDivElement>(null);

    /**
     * Asks for the next page as the bottom of the list approaches.
     *
     * An effect because an observer is a subscription to the page, not a fetch: the request
     * itself is TanStack's, and this only says when. 600px early, so the next rows are
     * usually there before anybody reaches the gap.
     */
    useEffect(() => {
        const node = sentinel.current;

        if (!node || !hasNextPage || typeof IntersectionObserver === "undefined") {
            return;
        }

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting) && !isFetchingNextPage) {
                    void fetchNextPage();
                }
            },
            { rootMargin: "600px 0px" }
        );

        observer.observe(node);

        return () => observer.disconnect();
    }, [fetchNextPage, hasNextPage, isFetchingNextPage]);

    if (query.error) {
        return <LoadFailed error={query.error} onRetry={() => void query.refetch()} />;
    }

    const rows = query.data?.pages.flatMap((page) => page.rows) ?? [];
    const total = query.data?.pages[0]?.total ?? 0;
    const unfiltered = query.data?.pages[0]?.unfiltered ?? 0;
    const settled = settling(query.isPlaceholderData);

    // A system with nothing in it at all. One whose tags are all filtered out still says so.
    if (!query.isLoading && unfiltered === 0 && empty === null) {
        return null;
    }

    return (
        <Stack gap={0}>
            {heading && (
                <Title order={3} mb={4} data-beside-filters>
                    {heading}
                </Title>
            )}
            {unfiltered > 0 && (
                <Group gap="md" mb="xs" data-beside-filters>
                    <Text size="sm" c="dimmed">
                        {total === unfiltered
                            ? total.toLocaleString()
                            : `${total.toLocaleString()} of ${unfiltered.toLocaleString()}`}
                    </Text>
                    {/* Everything any of them is on, as one grid (§14e). Once the list is
                        narrowed, which is when "all of these, together" is the next question. */}
                    {(filtered || Boolean(search)) && total > 0 && (
                        <Button
                            component={Link}
                            href={gridHref(rows.map((row) => row.tag.id))}
                            variant="subtle"
                            color="brass"
                            size="sm"
                            mih={wide ? undefined : BROWSE_TOUCH_HEIGHT}
                        >
                            {total <= TAG_GRID_LIMIT || unlimited
                                ? "Open these as a grid"
                                : `Open the first ${TAG_GRID_LIMIT} as a grid`}
                        </Button>
                    )}
                </Group>
            )}

            {query.isLoading ? (
                <Center h={160}>
                    <Loader size="sm" color="brass" />
                </Center>
            ) : rows.length === 0 ? (
                <Text size="sm" c="dimmed" py="md" data-beside-filters>
                    {unfiltered === 0
                        ? empty
                        : search && !filtered
                          ? "Nothing by that name."
                          : onlyMark === "favorite"
                            ? "No favourites here yet. Tap the heart beside a name to add one."
                            : onlyMark === "honored"
                              ? "No honours bestowed yet. Tap a favourite's heart to bestow them."
                              : "Nothing here matches these filters."}
                </Text>
            ) : view === "hang" ? (
                <Box {...settled} data-under-filters>
                    <TagHang
                        rows={rows}
                        scope={scope}
                        curator={curator}
                        seed={seed}
                        onDone={onDone}
                    />
                </Box>
            ) : view === "tiles" ? (
                // The names for the last search or sort stay up and settle while the next
                // answer loads.
                <Box
                    className={`${tileClasses.wall} ${settled.className}`}
                    aria-busy={settled["aria-busy"]}
                    data-under-filters
                >
                    {rows.map((row) => (
                        <TagTile
                            key={row.tag.id}
                            row={row}
                            sort={sort}
                            keywordId={keywordId}
                            scope={scope}
                            curator={curator}
                            seed={seed}
                            onDone={onDone}
                        />
                    ))}
                </Box>
            ) : view === "table" ? (
                <Box {...settled} data-under-filters>
                    <TagTable
                        rows={rows}
                        sort={sort}
                        direction={direction}
                        onSort={onSort}
                        keywordId={keywordId}
                        showSharpness={(filters.sharpness?.length ?? 0) > 0}
                        scope={scope}
                        curator={curator}
                        seed={seed}
                        onDone={onDone}
                    />
                </Box>
            ) : (
                <Box {...settled} data-under-filters>
                    {rows.map((row) => (
                        <TagMosaicRow
                            key={row.tag.id}
                            row={row}
                            sort={sort}
                            keywordId={keywordId}
                            // A performer's portrait has a column of its own; once any row on
                            // the page has one, every row keeps it, so the names start in line.
                            pictureSlot={rows.some(
                                (other) => other.tag.kind === "performer" && other.tag.picture
                            )}
                            scope={scope}
                            curator={curator}
                            seed={seed}
                            onDone={onDone}
                        />
                    ))}
                </Box>
            )}

            <Box ref={sentinel} />

            {hasNextPage && (
                <Center py="md">
                    <Button
                        variant="subtle"
                        color="brass"
                        loading={isFetchingNextPage}
                        onClick={() => void fetchNextPage()}
                    >
                        Show more
                    </Button>
                </Center>
            )}
        </Stack>
    );
};
