"use client";

import { useState } from "react";
import Link from "next/link";
import { Box, Checkbox, Group, Table, Text, UnstyledButton } from "@mantine/core";

import {
    describedKinds,
    isDescribedKind,
    pictureSharpness,
    tagBrowseNaturalDirection,
    type SortDirection,
    type TagBrowseRow,
    type TagBrowseSort,
    TAG_KEYWORD_SELECTION_LIMIT,
} from "@private-stock/core";

import { facetLabelPlural } from "@/lib/facetLabels";
import { itemsOf, keywordListHref, SHARPNESS_LABELS, togetherHref } from "@/lib/tagBrowseView";
import { tagPictureOrigin } from "@/lib/tagPictureOrigin";
import { HeartGlyph } from "@/components/media/Glyph";
import { TagRowActions } from "@/components/tags/TagRowActions";

import { SharedMark } from "./SharedMark";
import { TagHeart } from "./TagHeart";
import { itemsText } from "./KeywordFact";
import { averageText, tagDay } from "./tagFigures";
import { TagPictureArt } from "./TagPictureArt";
import { TagSelectionBar } from "./TagSelectionBar";
import classes from "./TagTable.module.scss";

/**
 * A facet as a ledger (§6 "Tags: three views"): one line a tag, its figures in columns, for
 * comparing and for tidying -- the view for a facet of thousands.
 *
 * A column's heading is a second handle on the page's one order: pressing it sets the order the
 * menu shows, and pressing it again reverses it. The heart's puts honors first,
 * then the other favorites. A column with no order of its own, as the picture, has a plain one.
 *
 * Rows can be ticked, to publish, delete or -- performers and sources -- put keywords on several
 * at once (§6 "Tidying the vocabulary"). A tick lasts while its row is listed: taking "acquire more" off
 * everybody in the list filtered by it leaves nobody ticked out of sight.
 *
 * The picture's sharpness has a column only while the Sharpness filter is on: that is when the
 * question is being asked, and the rest of the time it is noise in a column of figures. So does
 * the one keyword a list is filtered by: on how many of their items it is, and the list's order by
 * it.
 *
 * Performers and sources have a Keywords column (§6 "Keywords, on them and on their videos"):
 * their own, boxed, then the few most on their items, plain and with how many. Keywords have how
 * many performers and sources they reach.
 */

interface TagTableProps {
    rows: TagBrowseRow[];
    sort: TagBrowseSort;
    direction: SortDirection;
    onSort: (sort: TagBrowseSort, direction: SortDirection | null) => void;
    /** The one keyword the list is filtered by. */
    keywordId: string | null;
    showSharpness: boolean;
    seed: number;
    onDone: (message: string) => void;
}

interface Column {
    label: string;
    sort?: TagBrowseSort;
    numeric?: boolean;
    /** Drawn in place of the label, which is then only read out. */
    glyph?: React.ReactNode;
    className?: string;
}

const NAME_COLUMN: Column = { label: "Name", sort: "name" };

const COLUMNS: Column[] = [
    { label: "Videos", sort: "count", numeric: true },
    { label: "Photos", sort: "photos", numeric: true },
    { label: "Your clips", sort: "clips", numeric: true },
    { label: "Your average", sort: "rating", numeric: true },
    { label: "Last tagged", sort: "recent", numeric: true },
];

/** Headed by the heart its cells are, there being no room for a word over one. */
const MARK_COLUMN: Column = {
    label: "Favourites",
    sort: "favorite",
    glyph: <HeartGlyph size={14} />,
    className: classes.markCell,
};

const Heading: React.FC<{
    column: Column;
    sort: TagBrowseSort;
    direction: SortDirection;
    onSort: TagTableProps["onSort"];
}> = ({ column, sort, direction, onSort }) => {
    const active = column.sort === sort;
    const ariaSort = active ? (direction === "asc" ? "ascending" : "descending") : undefined;
    const label = column.glyph ? (
        <>
            {column.glyph}
            <span className={classes.hidden}>{column.label}</span>
        </>
    ) : (
        column.label
    );

    return (
        <Table.Th
            className={`${classes.heading} ${column.className ?? ""}`}
            title={column.glyph ? column.label : undefined}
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
                    {label}
                    <span className={classes.arrow} aria-hidden>
                        {active ? (direction === "asc" ? "▲" : "▼") : ""}
                    </span>
                </UnstyledButton>
            ) : (
                label
            )}
        </Table.Th>
    );
};

/** The items of a row's that carry a keyword. */
const itemsHref = (row: TagBrowseRow, keywordId: string): string =>
    togetherHref(row.tag.id, keywordId, itemsOf(row));

const KeywordsCell: React.FC<{ row: TagBrowseRow }> = ({ row }) => (
    <Group gap={8} wrap="wrap">
        {row.keywords?.map((keyword) =>
            keyword.onThem ? (
                <Link key={keyword.tagId} href={`/tags/${keyword.tagId}`} className={classes.own}>
                    {keyword.name}
                </Link>
            ) : (
                <Link
                    key={keyword.tagId}
                    href={itemsHref(row, keyword.tagId)}
                    className={classes.onItems}
                    aria-label={`${keyword.name}, on ${keyword.items.toLocaleString()} of their items`}
                >
                    {keyword.name} <span>{keyword.items.toLocaleString()}</span>
                </Link>
            )
        )}
    </Group>
);

const SharpnessCell: React.FC<{ row: TagBrowseRow }> = ({ row }) => {
    const picture = row.tag.picture;

    if (!picture) {
        return (
            <Text span size="xs" c="dimmed">
                Stand-in
            </Text>
        );
    }

    if (picture.source === "carriers") {
        return (
            <Text span size="xs" c="dimmed">
                {tagPictureOrigin(row.tag.kind, picture)}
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
    keywordId: string | null;
    showSharpness: boolean;
    seed: number;
    onDone: (message: string) => void;
    ticked: boolean;
    onTick: () => void;
}> = ({ row, sort, keywordId, showSharpness, seed, onDone, ticked, onTick }) => {
    const { tag } = row;
    const profileHref = `/tags/${tag.id}?seed=${seed}`;
    const thumb = row.strip.find((item) => item.coverUrl)?.coverUrl;
    const lit = (own: TagBrowseSort) => (sort === own ? true : undefined);

    return (
        <Table.Tr data-ticked={ticked || undefined}>
            <Table.Td className={classes.tickCell}>
                <Checkbox
                    checked={ticked}
                    onChange={onTick}
                    aria-label={`Select ${tag.name}`}
                    classNames={{ root: classes.tick, body: classes.tickBody }}
                />
            </Table.Td>
            <Table.Td className={classes.thumbCell}>
                <Link
                    href={profileHref}
                    className={classes.thumb}
                    data-portrait={tag.kind === "performer" || undefined}
                    tabIndex={-1}
                    aria-hidden
                >
                    {tag.picture ? (
                        <TagPictureArt picture={tag.picture} size="small" />
                    ) : (
                        thumb && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={thumb} alt="" loading="lazy" decoding="async" />
                        )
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
                </Link>{" "}
                <SharedMark kind={tag.kind} isPrivate={tag.private} />
                {(tag.aliases?.length ?? 0) > 0 && (
                    <Text size="xs" c="dimmed" lineClamp={1} className={classes.aliases}>
                        also {tag.aliases?.join(", ")}
                    </Text>
                )}
            </Table.Td>
            {isDescribedKind(tag.kind) && (
                <Table.Td className={classes.keywordsCell}>
                    <KeywordsCell row={row} />
                </Table.Td>
            )}
            {keywordId && (
                <Table.Td data-numeric data-lit={lit("keywordItems")}>
                    {(row.picked?.items ?? 0) > 0 ? (
                        <Link href={itemsHref(row, keywordId)}>
                            {itemsText(row, row.picked?.items ?? 0)}
                        </Link>
                    ) : (
                        "0"
                    )}
                </Table.Td>
            )}
            {row.reach &&
                describedKinds.map((kind) => (
                    <Table.Td
                        key={kind}
                        data-numeric
                        data-lit={kind === "performer" ? lit("reach") : undefined}
                    >
                        {(row.reach?.[kind] ?? 0) > 0 ? (
                            <Link href={keywordListHref(kind, tag.id, "anywhere")}>
                                {row.reach?.[kind].toLocaleString()}
                            </Link>
                        ) : (
                            "0"
                        )}
                    </Table.Td>
                ))}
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
                <TagHeart
                    tagId={tag.id}
                    kind={tag.kind}
                    stored={row.favorite}
                    size="md"
                    name={tag.name}
                />
            </Table.Td>
            <Table.Td className={`${classes.markCell} ${classes.actionsCell}`}>
                <TagRowActions
                    tag={{ ...tag, mediaCount: row.videoCount + row.imageCount }}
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
    keywordId,
    showSharpness,
    seed,
    onDone,
}) => {
    const kind = rows[0]?.tag.kind ?? "";
    const columns: Column[] = [
        NAME_COLUMN,
        ...(isDescribedKind(kind) ? [{ label: facetLabelPlural("tag") }] : []),
        ...(keywordId ? [{ label: "With it", sort: "keywordItems" as const, numeric: true }] : []),
        ...(rows[0]?.reach
            ? describedKinds.map((each) => ({
                  label: facetLabelPlural(each),
                  sort: each === "performer" ? ("reach" as const) : undefined,
                  numeric: true,
              }))
            : []),
        ...COLUMNS,
    ];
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
                            <Table.Th className={classes.tickCell}>
                                <Checkbox
                                    checked={ticked.length >= most.length}
                                    indeterminate={ticked.length > 0 && ticked.length < most.length}
                                    onChange={() =>
                                        setPicked(new Set(ticked.length > 0 ? [] : most))
                                    }
                                    aria-label="Select every row listed"
                                    classNames={{ root: classes.tick, body: classes.tickBody }}
                                />
                            </Table.Th>
                            <Table.Th className={classes.heading}>
                                <span className={classes.hidden}>Picture</span>
                            </Table.Th>
                            {columns.map((column) => (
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
                            <Heading
                                column={MARK_COLUMN}
                                sort={sort}
                                direction={direction}
                                onSort={onSort}
                            />
                            <Table.Th className={`${classes.heading} ${classes.actionsCell}`}>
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
                                keywordId={keywordId}
                                showSharpness={showSharpness}
                                seed={seed}
                                onDone={onDone}
                                ticked={picked.has(row.tag.id)}
                                onTick={() => toggle(row.tag.id)}
                            />
                        ))}
                    </Table.Tbody>
                </Table>
            </Box>
            {ticked.length > 0 && (
                <TagSelectionBar
                    kind={kind}
                    tags={rows.map((row) => row.tag).filter((tag) => picked.has(tag.id))}
                    onClear={() => setPicked(new Set())}
                    onDone={onDone}
                />
            )}
        </>
    );
};
