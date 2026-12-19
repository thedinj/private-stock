"use client";

import { Box, Skeleton } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";

import {
    HALF_SHELVES,
    tagShelfQuery,
    type MediaKind,
    type MediaListItem,
    type MediaQuery,
    type TagShelf,
    type TagShelfId,
} from "@private-stock/core";

import { MediaTile } from "@/components/MediaTile";
import { SectionHead, ShelfTiles } from "@/components/library/LibraryRoom";
import { useTagCompanions } from "@/lib/api/tags";
import { GRID_GAP } from "@/lib/gridGeometry";
import { rememberShelf } from "@/lib/returnTo";
import { useGridWidth } from "@/lib/useGridWidth";
import { useNearViewport } from "@/lib/useNearViewport";

import { dayCompanion } from "./dayCompanion";
import classes from "./TagShelves.module.scss";

/**
 * A tag's shelves (§6 "A tag's shelves"): Recently added, the day's three, then its photos.
 *
 * The server chose them and kept any item to one shelf; this draws them. Each heading opens the
 * grid of the same question (`tagShelfQuery`). Shelves differ in shape as well as question:
 * "Worth another look" is led by one large picture, and the short questions sit two abreast
 * when the day draws two of them.
 */

interface TagShelvesProps {
    tagId: string;
    seed: number;
    /** What the page shows: its videos, or its photos when it has none (§14e). */
    kind: MediaKind;
    shelves: TagShelf[];
}

const TITLES: Record<TagShelfId, { title: string; note?: string }> = {
    recent: { title: "Recently added" },
    unwatched: { title: "Not yet watched", note: "never opened" },
    rediscover: { title: "Worth another look", note: "your 4★ and up, not opened in six months" },
    with: { title: "With" },
    upright: { title: "Held upright", note: "the portrait ones" },
    quick: { title: "Quick ones", note: "under five minutes" },
    topRated: { title: "Top rated" },
    sharpOrSmooth: { title: "Sharp & smooth", note: "above 1080p or 30 fps" },
    hearts: { title: "Your hearts" },
    toRate: { title: "Still to rate", note: "watched, never rated" },
    photos: { title: "Photos" },
};

/** The grid a shelf's heading opens: the tag's items of the page's kind, asked the same thing. */
const shelfHref = (tagId: string, seed: number, kind: MediaKind, id: TagShelfId): string => {
    const params = new URLSearchParams({ view: "grid", tags: tagId });

    if (id === "photos") {
        // Shuffled by the page's seed, as the shelf is, so the grid opens on the same order.
        params.set("kind", "image");
        params.set("sort", "random");
        params.set("seed", String(seed));
        return `/?${params.toString()}`;
    }

    if (kind === "image") params.set("kind", "image");

    const query: Partial<MediaQuery> = tagShelfQuery(id, kind) ?? {};

    for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null) continue;
        params.set(
            key,
            value === true ? "1" : typeof value === "object" ? JSON.stringify(value) : String(value)
        );
    }

    return `/?${params.toString()}`;
};

/** One large picture, then the rest beside it: the shelf that offers one thing first. */
const LeadShelf: React.FC<{ items: MediaListItem[] }> = ({ items }) => {
    const [ref, width] = useGridWidth();
    /** The stylesheet's phone, where the rest go under the picture rather than beside it. */
    const phone = useMediaQuery("(max-width: 48em)") ?? false;
    const [lead, ...rest] = items;
    const leadWidth = width === null ? 0 : phone ? width : (width - GRID_GAP) / 2;

    return (
        <Box ref={ref} className={classes.lead}>
            {width !== null && (
                <>
                    <Box style={{ flex: "none", width: leadWidth }}>
                        <MediaTile
                            item={lead}
                            onOpen={() => rememberShelf(items)}
                            shape={{ aspect: 16 / 9, height: (leadWidth * 9) / 16, whole: false }}
                        />
                    </Box>
                    {rest.length > 0 && (
                        <Box className={classes.leadRest}>
                            <ShelfTiles items={rest} />
                        </Box>
                    )}
                </>
            )}
        </Box>
    );
};

const Shelf: React.FC<{
    shelf: TagShelf;
    href: string;
}> = ({ shelf, href }) => {
    const { title, note } = TITLES[shelf.id];

    return (
        <Box>
            <SectionHead title={title} note={note} href={href} />
            {shelf.id === "rediscover" && shelf.items.length > 2 ? (
                <LeadShelf items={shelf.items} />
            ) : (
                <ShelfTiles items={shelf.items} />
            )}
        </Box>
    );
};

/**
 * The day's companion and what this tag shares with them, from "Found with", which is asked for
 * on its own once this is near the viewport (`useTagCompanions`, §20).
 */
const WithShelf: React.FC<{ tagId: string; seed: number; taken: ReadonlySet<string> }> = ({
    tagId,
    seed,
    taken,
}) => {
    const { ref, near } = useNearViewport<HTMLDivElement>();
    const { data } = useTagCompanions(tagId, seed, near);

    if (!data) {
        return (
            <Box ref={ref} aria-busy>
                <SectionHead title="With …" />
                <Skeleton height={160} radius="xs" />
            </Box>
        );
    }

    const day = dayCompanion(data.companions, seed, taken);

    if (!day) {
        return null;
    }

    const { companion, items } = day;
    const together = new URLSearchParams({ view: "grid", tags: `${tagId},${companion.tagId}` });

    return (
        <Box>
            <SectionHead
                title={`With ${companion.name}`}
                note={`${companion.shared.toLocaleString()} together`}
                href={`/?${together.toString()}`}
            />
            <ShelfTiles items={items} />
        </Box>
    );
};

export const TagShelves: React.FC<TagShelvesProps> = ({ tagId, seed, kind, shelves }) => {
    const taken = new Set(shelves.flatMap((shelf) => shelf.items.map((item) => item.id)));
    const draw = (shelf: TagShelf) =>
        shelf.id === "with" ? (
            <WithShelf key="with" tagId={tagId} seed={seed} taken={taken} />
        ) : (
            <Shelf key={shelf.id} shelf={shelf} href={shelfHref(tagId, seed, kind, shelf.id)} />
        );
    const drawn: React.ReactNode[] = [];

    for (let index = 0; index < shelves.length; index++) {
        const shelf = shelves[index];
        const next = shelves[index + 1];

        // Two short questions side by side; one alone keeps the whole width.
        if (HALF_SHELVES.has(shelf.id) && next && HALF_SHELVES.has(next.id)) {
            drawn.push(
                <Box key={`${shelf.id}+${next.id}`} className={classes.pair}>
                    {draw(shelf)}
                    {draw(next)}
                </Box>
            );
            index++;
        } else {
            drawn.push(draw(shelf));
        }
    }

    return <>{drawn}</>;
};
