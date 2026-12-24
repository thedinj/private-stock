"use client";

import Link from "next/link";
import { Box, Text } from "@mantine/core";

import type { TagBrowseRow, TagBrowseSort, TagScope } from "@private-stock/core";

import { useTagFavorite } from "@/lib/api/tags";
import { rememberShelf } from "@/lib/returnTo";
import { FavoriteToggle } from "@/components/FavoriteToggle";
import { TagRowActions } from "@/components/tags/TagRowActions";

import { KeywordFact } from "./KeywordFact";
import { KindCounts } from "./KindCounts";
import { averageText } from "./tagFigures";
import classes from "./TagMosaicRow.module.scss";
import { tagDay } from "./TagSortFact";

/**
 * One tag as a row with a mosaic of what it is on (§6 "Tags: five views"): the name and its
 * figures, then one large frame and seven small, and a last frame saying how many more.
 *
 * The rows view for every facet. Where the strip it replaced was one size of frame, the mosaic
 * leads with one picture large enough to recognise a place or a face by -- the tag's own
 * picture for a source or a keyword, the strip's first item otherwise -- and fills in the range
 * around it. A performer's portrait has a column of its own before the name, as it had.
 *
 * Every frame opens its item, the strip being the set the viewer steps along; the last opens
 * the tag's items as a grid. On a narrow row the mosaic keeps the large frame, three small and
 * the count, and never a sliver of a fourth.
 */

interface TagMosaicRowProps {
    row: TagBrowseRow;
    sort: TagBrowseSort;
    /** The one keyword the list is filtered by, whose figures the row gives. */
    keywordId: string | null;
    scope: TagScope;
    curator: boolean;
    seed: number;
    onDone: (message: string) => void;
    /** Whether the list keeps a column for portraits, some of its rows having one. */
    pictureSlot: boolean;
}

/** Small frames after the large one. */
const SMALL = 7;

export const TagMosaicRow: React.FC<TagMosaicRowProps> = ({
    row,
    sort,
    keywordId,
    scope,
    curator,
    seed,
    onDone,
    pictureSlot,
}) => {
    const { tag } = row;
    const profileHref = `/tags/${tag.id}?seed=${seed}`;
    const { favorite, toggle, burstKey } = useTagFavorite(tag.id, row.favorite);
    const performer = tag.kind === "performer";
    // A source's or keyword's own picture leads the mosaic, and the item it was cut from is not
    // shown again beside it. A performer's portrait is a face, and leaves the strip alone.
    const ownFrom = performer ? null : (tag.picture?.mediaId ?? null);
    const strip = ownFrom ? row.strip.filter((item) => item.id !== ownFrom) : row.strip;
    const ownLead = !performer && tag.picture ? tag.picture.url : null;
    const lead = ownLead ? null : (strip[0] ?? null);
    const small = strip.slice(ownLead ? 0 : 1).slice(0, SMALL);
    // The strip is videos unless the tag has none; what is beyond it is of the same kind.
    const stripKind = row.videoCount > 0 ? "video" : "image";
    // The own picture's item counts as shown: it is the picture.
    const shown = (lead ? 1 : 0) + small.length + (ownLead && ownFrom ? 1 : 0);
    const more = (stripKind === "video" ? row.videoCount : row.imageCount) - shown;
    const gridHref = `/?view=grid&tags=${encodeURIComponent(tag.id)}&kind=${stripKind}`;
    const portrait = performer ? tag.picture?.smallUrl : null;
    const sortFact = sort === "created" ? `Created ${tagDay(row.createdAt)}` : null;

    return (
        <Box className={classes.row} data-pictured={pictureSlot || undefined}>
            {pictureSlot &&
                (portrait ? (
                    <Link href={profileHref} className={classes.portrait} tabIndex={-1} aria-hidden>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={portrait} alt="" loading="lazy" decoding="async" />
                    </Link>
                ) : (
                    <Box className={classes.slot} />
                ))}

            <Box className={classes.label}>
                <Box className={classes.nameLine}>
                    <Link
                        href={profileHref}
                        className={classes.name}
                        data-unnamed={tag.unnamed || undefined}
                    >
                        {tag.name}
                    </Link>
                    <Box component="span" className={classes.heart}>
                        <FavoriteToggle
                            favorite={favorite}
                            onToggle={toggle}
                            burstKey={burstKey}
                            size="md"
                            subject={tag.name}
                        />
                    </Box>
                </Box>
                {(tag.aliases?.length ?? 0) > 0 && (
                    <Text size="xs" c="dimmed" lineClamp={1}>
                        also {tag.aliases?.join(", ")}
                    </Text>
                )}
                <KindCounts
                    tagId={tag.id}
                    videoCount={row.videoCount}
                    imageCount={row.imageCount}
                    clipCount={row.clipCount}
                    reach={row.reach}
                />
                <KeywordFact row={row} keywordId={keywordId} />
                <Text size="xs" className={classes.facts}>
                    <span data-lit={sort === "rating" || undefined}>
                        {averageText(row.averageRating)} your average
                    </span>
                    {row.lastTaggedAt && (
                        <>
                            {" · "}
                            <span data-lit={sort === "recent" || undefined}>
                                tagged {tagDay(row.lastTaggedAt)}
                            </span>
                        </>
                    )}
                    {sortFact && (
                        <>
                            {" · "}
                            <span data-lit>{sortFact}</span>
                        </>
                    )}
                </Text>
            </Box>

            <Box className={classes.mosaicArea}>
                <Box className={classes.mosaic}>
                    {ownLead ? (
                        <Link
                            href={profileHref}
                            className={classes.lead}
                            data-own
                            aria-label={tag.name}
                        >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={ownLead} alt="" loading="lazy" decoding="async" />
                        </Link>
                    ) : lead ? (
                        <Link
                            href={`/media/${lead.id}`}
                            className={classes.lead}
                            title={lead.title}
                            onClick={() => rememberShelf(strip)}
                        >
                            {lead.coverUrl && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                    src={lead.coverUrl}
                                    alt={lead.title}
                                    loading="lazy"
                                    decoding="async"
                                />
                            )}
                        </Link>
                    ) : (
                        <Box className={classes.lead} />
                    )}

                    {small.map((item, index) => (
                        <Link
                            key={item.id}
                            href={`/media/${item.id}`}
                            className={classes.small}
                            data-extra={index >= 3 || undefined}
                            title={item.title}
                            onClick={() => rememberShelf(strip)}
                        >
                            {item.coverUrl && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                    src={item.coverUrl}
                                    alt={item.title}
                                    loading="lazy"
                                    decoding="async"
                                />
                            )}
                        </Link>
                    ))}

                    {more > 0 && (
                        <Link href={gridHref} className={classes.more}>
                            <span className={classes.moreCount}>+{more.toLocaleString()}</span>
                            <span>See all</span>
                        </Link>
                    )}
                </Box>
            </Box>

            <Box className={classes.actions}>
                <TagRowActions
                    tag={{ ...tag, mediaCount: row.videoCount + row.imageCount }}
                    scope={scope}
                    curator={curator}
                    onDone={onDone}
                    variant="menu"
                />
            </Box>
        </Box>
    );
};
