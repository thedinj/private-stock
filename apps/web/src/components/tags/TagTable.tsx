"use client";

import { useState } from "react";
import Link from "next/link";
import { Box, Checkbox, Table, Text, UnstyledButton } from "@mantine/core";

import {
    isDescribedKind,
    pictureSharpness,
    tagBrowseNaturalDirection,
    type SortDirection,
    type TagBrowseRow,
    type TagBrowseSort,
    type TagScope,
    TAG_KEYWORD_SELECTION_LIMIT,
} from "@private-stock/core";

import { useTagFavorite } from "@/lib/api/tags";
import { SHARPNESS_LABELS } from "@/lib/tagBrowseView";
import { FavoriteToggle } from "@/components/FavoriteToggle";
import { TagRowActions } from "@/components/tags/TagRowActions";

import { averageText } from "./tagFigures";
import { TagSelectionBar } from "./TagSelectionBar";
import classes from "./TagTable.module.scss";
import { tagDay } from "./TagSortFact";

/**
 * A facet as a ledger (§6 "Tags: five views"): one line a tag, its figures in columns, for
 * comparing and for tidying -- the view for a facet of thousands.
 *
 * A column's heading is a second handle on the page's one order: pressing it sets the order the
 * menu shows, and pressing it again reverses it. Columns with no order of their own -- the
 * picture, the heart -- have plain headings.
 *
 * Performers and sources can be ticked, to put keywords on several at once (§6 "Keywords on
 * performers and sources"). A tick lasts while its row is listed: taking "acquire more" off
 * everybody in the list filtered by it leaves nobody ticked out of sight.
 *
 * The picture's sharpness has a column only while the Sharpness filter is on: that is when the
 * question is being asked, and the rest of the time it is noise in a column of figures.
 */

interface TagTableProps {
    rows: TagBrowseRow[];
    sort: TagBrowseSort;
    direction: SortDirection;
    onSort: (sort: TagBrowseSort, direction: SortDirection | null) => void;
    showSharpness: boolean;
    scope: TagScope;
    curator: boolean;
    seed: number;
    onDone: (message: string) => void;
}

interface Column {
    label: string;
    sort?: TagBrowseSort;
    numeric?: boolean;
}

const COLUMNS: Column[] = [
    { label: "Name", sort: "name" },
    { label: "Videos", sort: "count", numeric: true },
    { label: "Photos", sort: "photos", numeric: true },
    { label: "Your clips", sort: "clips", numeric: true },
    { label: "Your average", sort: "rating", numeric: true },
    { label: "Last tagged", sort: "recent", numeric: true },
];

const Heading: React.FC<{
    column: Column;
    sort: TagBrowseSort;
    direction: SortDirection;
    onSort: TagTableProps["onSort"];
}> = ({ column, sort, direction, onSort }) => {
    const active = column.sort === sort;
    const ariaSort = active ? (direction === "asc" ? "ascending" : "descending") : undefined;

    return (
        <Table.Th
            className={classes.heading}
            data-numeric={column.numeric || undefined}
            aria-sort={ariaSort}
        >
            {column.sort ? (
                <UnstyledButton
                    className={classes.sortButton}
                    data-active={active || undefined}
                    onClick={() => {
                        const own = column.sort!;

                        if (!active) {
                            onSort(own, null);
                        } else {
                            const next = direction === "asc" ? "desc" : "asc";

                            onSort(own, next === tagBrowseNaturalDirection(own) ? null : next);
                        }
                    }}
                >
                    {column.label}
                    <span className={classes.arrow} aria-hidden>
                        {active ? (direction === "asc" ? "▲" : "▼") : ""}
                    </span>
                </UnstyledButton>
            ) : (
                column.label
            )}
        </Table.Th>
    );
};

const SharpnessCell: React.FC<{ row: TagBrowseRow }> = ({ row }) => {
    const picture = row.tag.picture;

    if (!picture) {
        return (
            <Text span size="xs" c="dimmed">
                Stand-in
            </Text>
        );
    }

    if (picture.sourcePx === null) {
        return (
            <Text span size="xs" c="dimmed">
                Not measured
            </Text>
        );
    }

    const sharpness = pictureSharpness(picture.sourcePx);

    return (
        <Text span size="xs" className={classes.sharpness} data-sharpness={sharpness}>
            {SHARPNESS_LABELS[sharpness]} · {picture.sourcePx.toLocaleString()} px
        </Text>
    );
};

const TableRow: React.FC<{
    row: TagBrowseRow;
    sort: TagBrowseSort;
    showSharpness: boolean;
    scope: TagScope;
    curator: boolean;
    seed: number;
    onDone: (message: string) => void;
    /** Whether it is ticked, where this facet's tags can be. */
    ticked: boolean | null;
    onTick: () => void;
}> = ({ row, sort, showSharpness, scope, curator, seed, onDone, ticked, onTick }) => {
    const { tag } = row;
    const profileHref = `/tags/${tag.id}?seed=${seed}`;
    const { favorite, toggle, burstKey } = useTagFavorite(tag.id, row.favorite);
    const thumb = tag.picture?.smallUrl ?? row.strip.find((item) => item.coverUrl)?.coverUrl;
    const lit = (own: TagBrowseSort) => (sort === own ? true : undefined);

    return (
        <Table.Tr data-ticked={ticked || undefined}>
            {ticked !== null && (
                <Table.Td className={classes.tickCell}>
                    <Checkbox
                        checked={ticked}
                        onChange={onTick}
                        aria-label={`Select ${tag.name}`}
                        classNames={{ root: classes.tick, body: classes.tickBody }}
                    />
                </Table.Td>
            )}
            <Table.Td className={classes.thumbCell}>
                <Link
                    href={profileHref}
                    className={classes.thumb}
                    data-portrait={tag.kind === "performer" || undefined}
                    tabIndex={-1}
                    aria-hidden
                >
                    {thumb && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={thumb} alt="" loading="lazy" decoding="async" />
                    )}
                </Link>
            </Table.Td>
            <Table.Td className={classes.nameCell}>
                <Link
                    href={profileHref}
                    className={classes.name}
                    data-lit={lit("name")}
                    data-unnamed={tag.unnamed || undefined}
                >
                    {tag.name}
                </Link>
                {(tag.aliases?.length ?? 0) > 0 && (
                    <Text size="xs" c="dimmed" lineClamp={1}>
                        also {tag.aliases?.join(", ")}
                    </Text>
                )}
            </Table.Td>
            <Table.Td data-numeric data-lit={lit("count")}>
                {row.videoCount > 0 ? (
                    <Link href={`/?view=grid&tags=${encodeURIComponent(tag.id)}&kind=video`}>
                        {row.videoCount.toLocaleString()}
                    </Link>
                ) : (
                    "0"
                )}
            </Table.Td>
            <Table.Td data-numeric data-lit={lit("photos")}>
                {row.imageCount > 0 ? (
                    <Link href={`/?view=grid&tags=${encodeURIComponent(tag.id)}&kind=image`}>
                        {row.imageCount.toLocaleString()}
                    </Link>
                ) : (
                    "0"
                )}
            </Table.Td>
            <Table.Td data-numeric data-lit={lit("clips")}>
                {row.clipCount > 0 ? (
                    <Link href={`/?view=grid&tags=${encodeURIComponent(tag.id)}&kind=clip`}>
                        {row.clipCount.toLocaleString()}
                    </Link>
                ) : (
                    "0"
                )}
            </Table.Td>
            <Table.Td data-numeric data-lit={lit("rating")}>
                {averageText(row.averageRating)}
            </Table.Td>
            <Table.Td data-numeric data-lit={lit("recent")}>
                {row.lastTaggedAt ? tagDay(row.lastTaggedAt) : "—"}
            </Table.Td>
            {showSharpness && (
                <Table.Td>
                    <SharpnessCell row={row} />
                </Table.Td>
            )}
            <Table.Td className={classes.markCell}>
                <FavoriteToggle
                    favorite={favorite}
                    onToggle={toggle}
                    burstKey={burstKey}
                    size="md"
                    subject={tag.name}
                />
            </Table.Td>
            <Table.Td className={classes.markCell}>
                <TagRowActions
                    tag={{ ...tag, mediaCount: row.videoCount + row.imageCount }}
                    scope={scope}
                    curator={curator}
                    onDone={onDone}
                    variant="menu"
                />
            </Table.Td>
        </Table.Tr>
    );
};

export const TagTable: React.FC<TagTableProps> = ({
    rows,
    sort,
    direction,
    onSort,
    showSharpness,
    scope,
    curator,
    seed,
    onDone,
}) => {
    const kind = rows[0]?.tag.kind ?? "";
    const tickable = isDescribedKind(kind);
    const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
    const listed = rows.map((row) => row.tag.id);
    const ticked = listed.filter((id) => picked.has(id));
    // One change covers so many; "all" ticks that many from the top.
    const most = listed.slice(0, TAG_KEYWORD_SELECTION_LIMIT);

    const toggle = (id: string) => {
        const next = new Set(ticked);

        if (!next.delete(id) && next.size < TAG_KEYWORD_SELECTION_LIMIT) next.add(id);
        setPicked(next);
    };

    return (
        <>
            {/* Sideways on a phone rather than squeezed: a ledger's columns are the point of it. */}
            <Box className={classes.scroller}>
                <Table className={classes.table} verticalSpacing={6} horizontalSpacing="sm">
                    <Table.Thead>
                        <Table.Tr>
                            {tickable && (
                                <Table.Th className={classes.tickCell}>
                                    <Checkbox
                                        checked={ticked.length >= most.length}
                                        indeterminate={
                                            ticked.length > 0 && ticked.length < most.length
                                        }
                                        onChange={() =>
                                            setPicked(new Set(ticked.length > 0 ? [] : most))
                                        }
                                        aria-label="Select every row listed"
                                        classNames={{ root: classes.tick, body: classes.tickBody }}
                                    />
                                </Table.Th>
                            )}
                            <Table.Th className={classes.heading}>
                                <span className={classes.hidden}>Picture</span>
                            </Table.Th>
                            {COLUMNS.map((column) => (
                                <Heading
                                    key={column.label}
                                    column={column}
                                    sort={sort}
                                    direction={direction}
                                    onSort={onSort}
                                />
                            ))}
                            {showSharpness && (
                                <Table.Th className={classes.heading}>Picture</Table.Th>
                            )}
                            <Table.Th className={classes.heading}>
                                <span className={classes.hidden}>Favourite</span>
                            </Table.Th>
                            <Table.Th className={classes.heading}>
                                <span className={classes.hidden}>Actions</span>
                            </Table.Th>
                        </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                        {rows.map((row) => (
                            <TableRow
                                key={row.tag.id}
                                row={row}
                                sort={sort}
                                showSharpness={showSharpness}
                                scope={scope}
                                curator={curator}
                                seed={seed}
                                onDone={onDone}
                                ticked={tickable ? picked.has(row.tag.id) : null}
                                onTick={() => toggle(row.tag.id)}
                            />
                        ))}
                    </Table.Tbody>
                </Table>
            </Box>
            {tickable && ticked.length > 0 && (
                <TagSelectionBar kind={kind} tagIds={ticked} onClear={() => setPicked(new Set())} />
            )}
        </>
    );
};
