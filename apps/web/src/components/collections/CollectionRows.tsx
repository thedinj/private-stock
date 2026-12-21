"use client";

import { Box, Group, Progress, Text } from "@mantine/core";

import type {
    CollectionBookmarkMark,
    CollectionCover,
    Playlist,
    SavedFilter,
} from "@private-stock/core";

import { FilmstripRow, type FilmstripFrame } from "@/components/browse/FilmstripRow";
import { playlistFacts } from "@/components/playlist/PlaylistCard";
import { useSavedFilterCovers } from "@/lib/api/savedFilters";
import { pictureAspect } from "@/lib/arrangement";
import { savedFilterHref } from "@/lib/libraryQuery";
import { useNearViewport } from "@/lib/useNearViewport";

import classes from "./CollectionRows.module.scss";
import { viewFacts } from "./ViewCard";

/**
 * A view or a playlist as a row on Views & playlists (§14c): the performer page's row, so the two
 * browse pages read the same way and a list of hundreds scans downward.
 *
 * The frames open the collection, not the item they show. A performer's strip is that person's
 * range, and stepping along it is the point; a collection's covers are its face, and the thing
 * somebody pressing one wants is the collection -- for a view, its grid, which already starts
 * with these items.
 */

/** Frames held in place while a view's covers are on their way, so the row does not jump. */
const PENDING_FRAMES = 8;

const framesOf = (covers: CollectionCover[], href: string): FilmstripFrame[] =>
    covers.map((cover) => ({
        key: cover.url,
        href,
        coverUrl: cover.url,
        aspect: pictureAspect(cover),
    }));

/**
 * The description with its first letter set as an initial -- when it starts with one. A
 * description that opens with a quote, a digit or an emoji is left as written: an initial
 * on a quotation mark is a typesetting error, not a flourish. `Array.from` splits by code
 * point, so a letter outside the BMP is not cut in half.
 */
const Initialled: React.FC<{ text: string }> = ({ text }) => {
    const [first, ...rest] = Array.from(text);
    if (!first || !/\p{L}/u.test(first)) return <>{text}</>;

    return (
        <>
            <span className={classes.initial}>{first}</span>
            {rest.join("")}
        </>
    );
};

/**
 * How far down your bookmark is (§14c "A bookmark"), as of when it was set: this page never
 * counts a view, so the bar is the place over the count taken then. How far down, not how much
 * is done.
 */
const BookmarkMark: React.FC<{ mark: CollectionBookmarkMark }> = ({ mark }) => (
    <Box maw={240}>
        <Group gap={6} wrap="nowrap">
            <svg width="9" height="13" viewBox="0 0 18 26" aria-hidden="true">
                <path d="M1 0v24l8-5.6 8 5.6V0" fill="var(--mantine-color-verdigris-5)" />
            </svg>
            <Text size="xs" c="verdigris.3">
                Item {(mark.position + 1).toLocaleString()} of {mark.total.toLocaleString()}
            </Text>
        </Group>
        <Progress
            mt={4}
            size={3}
            color="verdigris"
            value={mark.total > 0 ? ((mark.position + 1) / mark.total) * 100 : 0}
            aria-label="How far down the bookmark is"
        />
    </Box>
);

/** The facts line, what the collection says about itself under it, and your bookmark in it. */
const Facts: React.FC<{
    facts: string;
    description: string | null;
    bookmark: CollectionBookmarkMark | null;
}> = ({ facts, description, bookmark }) => (
    <>
        <Text size="xs" c="dimmed" tt="uppercase" lts="0.1em">
            {facts}
        </Text>
        {description && (
            <Text size="sm" c="dimmed" lineClamp={1}>
                <Initialled text={description} />
            </Text>
        )}
        {bookmark && <BookmarkMark mark={bookmark} />}
    </>
);

export const ViewRow: React.FC<{ filter: SavedFilter; menu?: React.ReactNode }> = ({
    filter,
    menu,
}) => {
    // Asked for once the row is near the screen, as the card's is (`ViewCard`).
    const { ref, near } = useNearViewport<HTMLDivElement>();
    const { data, isError } = useSavedFilterCovers(filter.id, near);
    const href = savedFilterHref(filter);
    const pending = data === undefined && !isError;

    return (
        <Box ref={ref}>
            <FilmstripRow
                name={filter.name}
                href={href}
                frames={
                    pending
                        ? Array.from({ length: PENDING_FRAMES }, (_, i) => ({
                              key: `pending-${i}`,
                              href,
                              coverUrl: null,
                          }))
                        : framesOf(data?.covers ?? [], href)
                }
                actions={menu}
            >
                <Facts
                    facts={viewFacts(filter)}
                    description={filter.description}
                    bookmark={filter.bookmark}
                />
            </FilmstripRow>
        </Box>
    );
};

export const PlaylistRow: React.FC<{ playlist: Playlist; menu?: React.ReactNode }> = ({
    playlist,
    menu,
}) => {
    const href = `/playlists/${playlist.id}`;

    return (
        <FilmstripRow
            name={playlist.name}
            href={href}
            frames={framesOf(playlist.covers, href)}
            actions={menu}
        >
            <Facts
                facts={playlistFacts(playlist)}
                description={playlist.description}
                bookmark={playlist.bookmark}
            />
        </FilmstripRow>
    );
};
