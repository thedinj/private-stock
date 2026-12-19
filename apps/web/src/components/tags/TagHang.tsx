"use client";

import Link from "next/link";
import { Box } from "@mantine/core";

import { TAG_BROWSE_PAGE_SIZE, type TagBrowseRow, type TagScope } from "@private-stock/core";

import { useTagFavorite } from "@/lib/api/tags";
import { FavoriteToggle } from "@/components/FavoriteToggle";
import { TagRowActions } from "@/components/tags/TagRowActions";

import classes from "./TagHang.module.scss";
import { tagFigures } from "./tagFigures";

/**
 * A facet hung like a salon wall (§6 "Tags: five views"): every tag a framed picture, the ones
 * that matter most to the viewer hung larger, packed edge to edge.
 *
 * The performers' default, and the most attractive way into any facet: a face, or a place's
 * best frame, at a size the library grid never shows. Larger are the viewer's hearts and the
 * biggest few of each page in the current order -- per page, so a page arriving below never
 * re-hangs the frames above it.
 *
 * At rest a frame says only its name. Hovering it lifts the ledger -- the cheap facts every
 * view states -- over the lower part of the picture; a touch screen has no hover, and opens the
 * tag's page for them instead.
 */

interface TagHangProps {
    rows: TagBrowseRow[];
    scope: TagScope;
    curator: boolean;
    seed: number;
    onDone: (message: string) => void;
}

/** At most this many large frames to a page: past it the wall is all large and nothing is. */
const LARGE_PER_PAGE = 5;
/** The biggest few of a page that hang large whether or not they are hearts. */
const BIGGEST_PER_PAGE = 2;

/** Which tags hang large: per page of the list, the hearts and the biggest few, capped. */
export const hangLarge = (rows: TagBrowseRow[]): Set<string> => {
    const large = new Set<string>();

    for (let start = 0; start < rows.length; start += TAG_BROWSE_PAGE_SIZE) {
        const page = rows.slice(start, start + TAG_BROWSE_PAGE_SIZE);
        const biggest = [...page]
            .sort((a, b) => b.videoCount + b.imageCount - (a.videoCount + a.imageCount))
            .slice(0, BIGGEST_PER_PAGE);
        // Hearts first, the biggest of them first; then the biggest that are not hearts.
        const ranked = [
            ...page.filter((row) => row.favorite).sort((a, b) => b.videoCount - a.videoCount),
            ...biggest.filter((row) => !row.favorite),
        ];

        ranked.slice(0, LARGE_PER_PAGE).forEach((row) => large.add(row.tag.id));
    }

    return large;
};

const HangFrame: React.FC<{
    row: TagBrowseRow;
    large: boolean;
    scope: TagScope;
    curator: boolean;
    seed: number;
    onDone: (message: string) => void;
}> = ({ row, large, scope, curator, seed, onDone }) => {
    const { tag } = row;
    const profileHref = `/tags/${tag.id}?seed=${seed}`;
    const { favorite, toggle, burstKey } = useTagFavorite(tag.id, row.favorite);
    // The tag's own picture, else the strip's first, which changes with the seed as a strip does.
    const cover = tag.picture?.url ?? row.strip.find((item) => item.coverUrl)?.coverUrl;

    return (
        <Box
            className={classes.frame}
            data-large={large || undefined}
            data-portrait={tag.kind === "performer" || undefined}
        >
            {/* The name is the link a screen reader announces; the picture is the same place. */}
            <Link href={profileHref} className={classes.picture} tabIndex={-1} aria-hidden>
                {cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={cover} alt="" loading="lazy" decoding="async" />
                ) : (
                    <Box className={classes.blank} />
                )}
            </Link>
            <Box className={classes.scrim} />

            <Box className={classes.menu}>
                <TagRowActions
                    tag={{ ...tag, mediaCount: row.videoCount + row.imageCount }}
                    scope={scope}
                    curator={curator}
                    onDone={onDone}
                    variant="menu"
                />
            </Box>

            <Box className={classes.plate}>
                <Box className={classes.nameLine}>
                    <Link href={profileHref} className={classes.name}>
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
                {/* Opened by hover or focus, by the rows trick: its height animates without
                    animating a height. */}
                <Box className={classes.reveal}>
                    <dl className={classes.ledger}>
                        {tagFigures(row).map((figure) => (
                            <div key={figure.label}>
                                <dt>{figure.label}</dt>
                                <dd>{figure.value}</dd>
                            </div>
                        ))}
                    </dl>
                </Box>
            </Box>
        </Box>
    );
};

export const TagHang: React.FC<TagHangProps> = ({ rows, scope, curator, seed, onDone }) => {
    const large = hangLarge(rows);
    const portraits = rows[0]?.tag.kind === "performer";

    return (
        <Box className={classes.wall} data-portrait={portraits || undefined}>
            {rows.map((row) => (
                <HangFrame
                    key={row.tag.id}
                    row={row}
                    large={large.has(row.tag.id)}
                    scope={scope}
                    curator={curator}
                    seed={seed}
                    onDone={onDone}
                />
            ))}
        </Box>
    );
};
