"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { Anchor, Box, Button, Center, Group, Loader, Stack, Text, Title } from "@mantine/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import type {
    HomeHero,
    HomeResponse,
    LibrarySummary,
    PourResponse,
    MediaListItem,
    ResolvedShelf,
    SavedFilter,
    Shelf,
} from "@private-stock/core";
import { domainProfiles, LOVED_GROUP, LOVED_NOT_LATELY_DAYS } from "@private-stock/core";

import { LoadFailed } from "@/components/LoadFailed";
import { getActiveDomain } from "@/lib/activeDomain";
import { useAuth } from "@/lib/api/AuthProvider";
import { MediaTile } from "@/components/MediaTile";
import { PlaylistCard } from "@/components/playlist/PlaylistCard";
import { PourCard, pollWhilePouring } from "@/components/library/PourCard";
import { HeroReels } from "@/components/library/HeroReels";
import { pictureAspect, shelfTiles } from "@/lib/arrangement";
import { GRID_GAP } from "@/lib/gridGeometry";
import { api } from "@/lib/api/client";
import { rememberReturn, rememberShelf } from "@/lib/returnTo";
import { usePlaylists } from "@/lib/api/playlists";
import { useSavedFilters } from "@/lib/api/savedFilters";
import { savedFilterHref } from "@/lib/libraryQuery";
import { useLiveUpdates } from "@/lib/events/useLiveUpdates";
import { useLibraries } from "@/lib/api/libraries";
import { formatTimecode } from "@/lib/timecode";
import { useFlipGrid } from "@/lib/useFlipGrid";
import { useGridWidth } from "@/lib/useGridWidth";
import { queryKeys } from "@/lib/api/queryKeys";

import classes from "./LibraryRoom.module.scss";

/**
 * The room (§14).
 *
 * The app had built the cellar and never this. Every screen was inventory — a rack of tiles,
 * paged, filtered, sorted — which is exactly right for finding one thing among two hundred
 * thousand and exactly wrong as the front door. This is the other half: you arrive, one thing
 * is offered, and the libraries are named doors rather than rows in a table.
 *
 * Built on `/api/home`, which has been shipping since §6 with no page consuming it. The
 * shelves, their limits and the per-account layout already exist; all that was missing was
 * somewhere to show them.
 */

const formatDuration = (ms: number | null): string | null => {
    if (!ms || ms <= 0) return null;

    const totalSeconds = Math.round(ms / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    return hours > 0
        ? `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
        : `${minutes}:${String(seconds).padStart(2, "0")}`;
};

/**
 * Where a shelf's "see all" goes.
 *
 * The shelf carries its own descriptor back from the server precisely so the client can
 * answer this without the server having to know any URLs (§6). Null where a shelf has no
 * honest equivalent as a filter — "recently viewed" is a walk of one viewer's views, and the
 * grid's "last viewed" sort carries on into everything never viewed, and a link that quietly showed something else would be
 * worse than no link.
 */
const shelfHref = (shelf: Shelf, filters: SavedFilter[]): string | null => {
    if (shelf.source === "tag") return `/?tags=${encodeURIComponent(shelf.tagId)}&view=grid`;

    /**
     * A saved filter's row leads to the filter, by the one definition of its address.
     *
     * Resolved against the list rather than built from the shelf, because the shelf carries
     * only the id and the grid reads expanded parameters — linking to `?filter=<id>` alone
     * would land on the unfiltered library wearing the filter's name, which is the worst of
     * both. Not finding it means the list has not arrived yet, and a row with no link for a
     * moment is better than a link to the wrong page.
     */
    if (shelf.source === "filter") {
        const filter = filters.find((candidate) => candidate.id === shelf.filterId);

        return filter ? savedFilterHref(filter) : null;
    }

    if (shelf.source !== "builtin") return null;

    switch (shelf.builtin) {
        case "recentlyAdded":
            return "/?view=grid";
        case "favorites":
            return "/?favorite=1&view=grid";
        case "topRated":
            return "/?sort=rating&view=grid";
        case "random":
            return "/?sort=random&view=grid";
        case "neverOpened":
            return "/?watched=never&sort=random&view=grid";
        case "lovedNotLately":
            return `/?${new URLSearchParams({
                groups: JSON.stringify([LOVED_GROUP]),
                notSeenFor: String(LOVED_NOT_LATELY_DAYS),
                sort: "lastViewed",
                direction: "asc",
                view: "grid",
            }).toString()}`;
        case "startedNotFinished":
            return "/?watched=started&sort=lastViewed&view=grid";
        case "recentlyViewed":
            return null;
    }
};

export const SectionHead: React.FC<{
    title: string;
    href?: string | null;
    more?: string;
    /** What the shelf is, where its name alone does not say: "under five minutes". */
    note?: string;
}> = ({ title, href, more, note }) => (
    <Box mb="sm">
        <Group justify="space-between" align="baseline" wrap="nowrap" gap="md">
            <Group gap="sm" align="baseline" wrap="nowrap" style={{ minWidth: 0 }}>
                {/* One line, clipped. A shelf can be named after a tag, and a tag is whatever
                    somebody typed -- an unclamped heading pushes "See all" off the row. */}
                <Title order={4} lineClamp={1} style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                    {title}
                </Title>
                {note && (
                    <Text size="sm" c="oak.3" lineClamp={1} visibleFrom="sm">
                        {note}
                    </Text>
                )}
            </Group>
            {href && (
                <Anchor
                    component={Link}
                    href={href}
                    size="sm"
                    c="brass.4"
                    underline="never"
                    style={{ flexShrink: 0 }}
                >
                    {more ?? "See all"} →
                </Anchor>
            )}
        </Group>
        <Box className={classes.rule} mt={10} />
    </Box>
);

/**
 * A shelf's tiles: whole rows of pictures in their own shapes (§14b, "Arrangements"). It does not
 * follow the library's arrangement -- a shelf is a glimpse, and has a height to keep.
 *
 * Each opens its item with the tiles on screen as the set, so the viewer carries on to the next
 * one when it finishes and stops after the last (§14b). The shelf is sent more than it shows, and
 * playing on into tiles nobody saw would make the row a lie about what comes next.
 *
 * It shows its changes (§14, "Motion"): racked in when it first appears, closing ranks when
 * something leaves. `live` for a shelf whose live updates apply as they come, so what joins it
 * while you watch arrives with its gilt edge rather than just appearing.
 */
export const ShelfTiles: React.FC<{ items: MediaListItem[]; live?: boolean }> = ({
    items,
    live = false,
}) => {
    const [widthRef, width] = useGridWidth();
    // A pixel short: the measured width is rounded, and a row half a pixel too wide would wrap.
    const sizes = width === null ? [] : shelfTiles(items.map(pictureAspect), width - 1);
    const shown = items.slice(0, sizes.length);

    const { ref: flipRef } = useFlipGrid(
        shown.map((item) => item.id),
        { live }
    );
    const ref = useCallback(
        (node: HTMLDivElement | null) => {
            widthRef(node);
            flipRef(node);
        },
        [widthRef, flipRef]
    );

    return (
        <Box ref={ref} className={classes.shelf}>
            {shown.map((item, index) => {
                const { width: tileWidth, height } = sizes[index];

                return (
                    // The slot is what moves; the tile inside it is never animated on its own.
                    <div
                        key={item.id}
                        data-flip-key={item.id}
                        style={{ flex: "none", width: tileWidth }}
                    >
                        <MediaTile
                            item={item}
                            onOpen={() => rememberShelf(shown)}
                            shape={{ aspect: tileWidth / height, height, whole: false }}
                        />
                    </div>
                );
            })}
        </Box>
    );
};

/**
 * The jumbotron while there are no reels to run (`HeroReels`): a library still being processed.
 *
 * One thing, offered: a still the viewer once took, which Play opens at its moment, or a random
 * video for somebody with none. Not a carousel: a rotating hero is a decision nobody asked to be
 * given repeatedly, and it makes the first thing you see depend on how long you took to look.
 */
const Hero: React.FC<{ hero: Exclude<HomeHero, { type: "reels" }> }> = ({ hero }) => {
    const { mediaId, title, picture, atMs, eyebrow, line } =
        hero.type === "still"
            ? {
                  mediaId: hero.still.mediaId,
                  title: hero.still.mediaTitle,
                  // The still itself: its rendering is a tile's width, and this is the screen's.
                  picture: hero.still.fullUrl,
                  atMs: hero.still.atMs,
                  eyebrow: "Your still",
                  line: [
                      hero.still.label,
                      hero.still.atMs === null ? null : `at ${formatTimecode(hero.still.atMs)}`,
                  ],
              }
            : {
                  mediaId: hero.item.id,
                  title: hero.item.title,
                  picture: hero.item.coverUrl,
                  atMs: null,
                  eyebrow: "Something else",
                  line: [
                      formatDuration(hero.item.durationMs),
                      hero.item.height ? `${hero.item.height}p` : null,
                  ],
              };
    const facts = line.filter(Boolean);

    return (
        <Box className={`${classes.bleed} ${classes.hero}`}>
            {picture ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={picture} alt="" className={classes.heroImage} />
            ) : (
                <Box className={classes.heroFallback} />
            )}

            <Box className={classes.scrimSide} />
            <Box className={classes.scrimFoot} />

            <Box className={classes.heroCopy}>
                <Text className={classes.eyebrow}>{eyebrow}</Text>
                <h1 className={classes.heroTitle}>{title}</h1>
                {facts.length > 0 && <Text className={classes.heroLine}>{facts.join(" · ")}</Text>}
                <Group gap="sm" wrap="wrap">
                    <Button
                        component={Link}
                        href={`/media/${mediaId}${atMs === null ? "" : `?at=${Math.round(atMs)}`}`}
                        color="brass"
                        size="md"
                        // On its own: there is no row it heads to play on into.
                        onClick={rememberReturn}
                    >
                        Play
                    </Button>
                </Group>
            </Box>
        </Box>
    );
};

const Invite: React.FC<{ library: LibrarySummary }> = ({ library }) => (
    <Link href={`/?root=${encodeURIComponent(library.id)}`} className={classes.invite}>
        {library.cover?.coverUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={library.cover.coverUrl} alt="" className={classes.inviteGhost} />
        )}
        <Box className={classes.inviteVeil} />
        <Box className={classes.inviteEdge} />
        <Box className={classes.inviteBody}>
            <Text className={classes.inviteName}>{library.label}</Text>
        </Box>
    </Link>
);

/**
 * An empty room, and nothing about the machine.
 *
 * This used to be `LibraryEmptyState`, which is a *diagnostic*: how many folders were found,
 * how many are enabled, whether a scan is running, and a button to go and turn roots on. All
 * of that is true and useful and none of it belongs on the front door — it is the state of
 * the installation, not of the collection, and the front door is where somebody arrives
 * hoping to be handed something.
 *
 * The diagnosis still exists, in the two places that can act on it: the library itself, which
 * is where you go when you expected to find things, and the admin screen, which is where they
 * get turned on. Here there is a sentence and a door.
 */
/**
 * The seed that names this visit to the Room, for its shuffled shelves (`homeService`'s `dealt`).
 *
 * One per visit, so every refetch while the page is open -- coming back to it, a live update --
 * is dealt the same hand instead of swapping the row under somebody reading it. A visit is new
 * when there is nothing cached to show: coming back while the last hand is still on screen keeps
 * it, and coming back after the cache has let it go is a fresh page anyway, with a fresh hand.
 */
let roomSeed = 0;

const newRoomSeed = (): number => Math.floor(Math.random() * 1_000_000);

/**
 * Named for the room it is in (§21): this said "the cellar" in every room.
 *
 * A room with no library yet is a different emptiness from one whose library has nothing
 * catalogued: the grid would be just as empty, so the way on is adding a library — for whoever
 * can.
 */
const RoomEmpty: React.FC<{ hasLibrary: boolean }> = ({ hasLibrary }) => {
    const { hasScope } = useAuth();
    const room = domainProfiles[getActiveDomain()].label;

    if (!hasLibrary) {
        return (
            <Center mih={320}>
                <Stack gap="xs" align="center" maw={440} ta="center">
                    <Text className={classes.eyebrow}>Nothing yet</Text>
                    <Title order={2}>The {room} has no library</Title>
                    <Text size="sm" c="dimmed">
                        {hasScope("admin")
                            ? `A library added while you are in the ${room} belongs to it.`
                            : `Nothing has been added to the ${room} yet.`}
                    </Text>
                    {hasScope("admin") && (
                        <Button component={Link} href="/admin/libraries" variant="default" mt="sm">
                            Add a library
                        </Button>
                    )}
                </Stack>
            </Center>
        );
    }

    return (
        <Center mih={320}>
            <Stack gap="xs" align="center" maw={440} ta="center">
                <Text className={classes.eyebrow}>Nothing yet</Text>
                <Title order={2}>The {room} is empty</Title>
                <Text size="sm" c="dimmed">
                    Once something has been catalogued, what you were last watching will be waiting
                    here.
                </Text>
                <Button
                    component={Link}
                    href="/?view=grid"
                    variant="default"
                    mt="sm"
                    onClick={rememberReturn}
                >
                    Open the library
                </Button>
            </Stack>
        </Center>
    );
};

export const LibraryRoom: React.FC = () => {
    /**
     * The front door hears about the library changing (§13b).
     *
     * It did not, which made this the page where the problem was most visible: it is where
     * everyone lands, and "recently added" that does not show what was recently added reads
     * as the scanner being broken rather than as a stale cache.
     *
     * `autoApply` is true because there is nothing here to disturb. The restraint the grid
     * needs — never reorder rows under somebody's cursor — is about a paged list being read
     * position by position; a shelf is a short row of what is newest, and refreshing it is
     * the entire point of it.
     */
    useLiveUpdates({ autoApply: true });

    const queryClient = useQueryClient();
    const [seed] = useState(() => {
        if (queryClient.getQueryData(queryKeys.home()) === undefined) {
            roomSeed = newRoomSeed();
        }

        return roomSeed;
    });

    const {
        data: home,
        isLoading: homeLoading,
        isError: homeFailed,
        error: homeError,
        refetch: refetchHome,
    } = useQuery({
        queryKey: queryKeys.home(),
        queryFn: () => api<HomeResponse>(`/api/home?seed=${seed}`),
    });

    /**
     * The pour (§14j), under the jumbotron: this evening's, or the line that asks for one. Held
     * a minute, so coming back from an item shows what it reached without a refetch every hop.
     */
    const { data: pour } = useQuery({
        queryKey: queryKeys.pour.of(null),
        queryFn: () => api<PourResponse>("/api/pour"),
        staleTime: 60_000,
        refetchInterval: pollWhilePouring,
    });

    const { data: libraries } = useLibraries();

    // Only so a filter shelf's "see all" can be addressed; the shelf's items come back with
    // the home response like every other row's.
    const { data: savedFilters } = useSavedFilters();

    /**
     * The household's own arrangements (§14b).
     *
     * A handful, not the list — the list is one click away and has a page of its own. Here
     * because a playlist is the most personal thing in the app and the room is where things
     * are offered: it belonged on the front door the moment a playlist had a face to show.
     */
    const { data: playlistData } = usePlaylists();

    const shelves: ResolvedShelf[] = (home?.shelves ?? []).filter(
        (shelf) => shelf.items.length > 0
    );

    const hero = home?.hero ?? null;

    if (homeLoading && !home) {
        return (
            <Center h={320}>
                <Loader color="brass" />
            </Center>
        );
    }

    /**
     * A request that failed is not an empty library.
     *
     * It read as one: no response meant no shelves, no shelves meant no hero, and the page
     * announced that the cellar was empty. A dropped connection is the commonest cause of
     * that on a NAS at home, and "everything you own is gone" is the worst available way to
     * report it. Checked before the empty state, never after.
     */
    if (homeFailed) {
        return <LoadFailed error={homeError} what="the room" onRetry={() => void refetchHome()} />;
    }

    if (!hero && shelves.length === 0) {
        return <RoomEmpty hasLibrary={(libraries?.libraries.length ?? 1) > 0} />;
    }

    return (
        <Box>
            {hero?.type === "reels" ? (
                <HeroReels reels={hero.reels} />
            ) : (
                hero && <Hero hero={hero} />
            )}

            <Stack gap={40} mt={hero ? 40 : 0}>
                {pour && <PourCard room={pour} />}

                {shelves.map((shelf) => (
                    <Box key={shelf.key}>
                        <SectionHead
                            title={shelf.title}
                            href={shelfHref(shelf.shelf, savedFilters?.filters ?? [])}
                        />
                        <ShelfTiles items={shelf.items} live />
                    </Box>
                ))}

                {/* The household's own arrangements, before the libraries (§14b).

                    A playlist is the most personal thing in the app -- an order somebody
                    chose -- so it sits above the doors into everybody's shelves. Four at
                    most: this is a glimpse and a way in, and the page that lists them all is
                    one click along the same line. Absent entirely when there are none,
                    rather than an empty rack inviting you to fill it. */}
                {(playlistData?.playlists.length ?? 0) > 0 && (
                    <Box>
                        <SectionHead title="Your playlists" href="/collections" />
                        <Box
                            style={{
                                display: "grid",
                                gridTemplateColumns:
                                    "repeat(auto-fill, minmax(min(240px, 100%), 1fr))",
                                gap: GRID_GAP,
                            }}
                        >
                            {playlistData?.playlists.slice(0, 4).map((playlist) => (
                                <PlaylistCard key={playlist.id} playlist={playlist} />
                            ))}
                        </Box>
                    </Box>
                )}

                {/* Two or more, or not at all. A section headed "Your libraries" holding one
                    card is a door beside the door you came through: everything on this page
                    is already that library, and the only thing the row adds is a second way
                    to say so — and the grid is one nav item away either way. The same rule
                    the sidebar already applies to its own list of libraries. */}
                {(libraries?.libraries.length ?? 0) > 1 && (
                    <Box>
                        <SectionHead title="Your libraries" href="/?view=grid" more="Browse all" />
                        <Box
                            style={{
                                display: "grid",
                                // One per row on a phone, where a library's name is the whole
                                // point and a 188px card cannot hold one.
                                // `auto-fit`, not `auto-fill`: empty tracks collapse, so
                                // one library fills the row instead of being a small card
                                // marooned in a four-column grid.
                                gridTemplateColumns:
                                    "repeat(auto-fit, minmax(min(260px, 100%), 1fr))",
                                gap: GRID_GAP,
                            }}
                        >
                            {libraries?.libraries.map((library) => (
                                <Invite key={library.id} library={library} />
                            ))}
                        </Box>
                    </Box>
                )}
            </Stack>
        </Box>
    );
};
