import {
    homeLayoutSchema,
    LOVED_GROUP,
    LOVED_NOT_LATELY_DAYS,
    SHELF_TILES,
    type BuiltinShelf,
    type Capture,
    type HeroLead,
    type HeroReel,
    type HeroTile,
    type HomeHero,
    type HomeLayout,
    type HomeResponse,
    type MediaListItem,
    type MediaQuery,
    type ResolvedShelf,
    type Shelf,
} from "@private-stock/core";
import {
    db,
    homeLayoutRepo,
    playlistRepo,
    read,
    runNow,
    runOffThread,
    savedFilterRepo,
    tagRepo,
    type ReadPlan,
} from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import { createTtlCache } from "../ttlCache";
import { artifactUrl } from "./artService";
import { toCapture } from "./frameService";
import { HERO_STYLE } from "./heroStyle";
import { inRoom, roomOf } from "./room";
import { listMediaReads, listPage } from "./mediaService";
import { queryCacheKey } from "./queryCacheKey";
import { findSavedQuery } from "./savedFilterService";
import { loadAdminSettings } from "./settingsService";

/**
 * The home page: several short rows, each a reference to something that produces items (§6).
 *
 * One request returns every shelf already filled. Four rows meant four round trips would show
 * the page assembling itself, which on a NAS over a slow link reads as broken rather than as
 * loading.
 *
 * Each shelf returns a few dozen rows at most, but what it *reads* to find them is another
 * matter on the NAS, where a statement costs the pages it touches (§20). Ordered shelves walk
 * an index and stop at their limit; a shuffled one cannot stop early, because a fair shuffle
 * has to see the whole matching set. So shuffled shelves draw from a cached sample instead of
 * walking the library on every visit (`sampleFor`), and the whole page is read under one
 * snapshot (`getHome`). Nothing else here caches.
 *
 * The page is a read plan (§20 "Reads off the thread"), and the route runs it on a reader
 * (`getHomeOffThread`): cold, one shelf's twenty-four rows were a 2.2 s statement on the web's
 * one thread (`[stall]`, 2026-11-28), and every cover and API call waited behind it. The
 * small lookups between reads -- the layout, a saved filter, a playlist's summary -- stay here.
 */

const BUILTIN_TITLES: Record<BuiltinShelf, string> = {
    recentlyViewed: "Recently viewed",
    recentlyAdded: "Recently added",
    topRated: "Top rated",
    favorites: "Favourites",
    random: "Something else",
    neverOpened: "Never opened",
    lovedNotLately: "Loved, not seen lately",
    startedNotFinished: "Started, not finished",
};

/**
 * The library query behind each builtin shelf.
 *
 * Expressed as `MediaQuery` rather than as bespoke SQL so a shelf and the grid it leads to
 * cannot disagree about what "top rated" means. `recentlyViewed` is the exception and is
 * handled separately — it is a walk of one user's overlay table, not a filter over the
 * library.
 *
 * Videos only, as the grid opens (§14e "Videos unless you ask"): the "see all" each leads to
 * carries no kind, which is the videos, and a shelf of photos above a grid without them would
 * be the disagreement this table exists to prevent. Recently viewed stays mixed -- a photo in it
 * was one somebody opened.
 */
const BUILTIN_QUERIES: Record<Exclude<BuiltinShelf, "recentlyViewed">, Partial<MediaQuery>> = {
    recentlyAdded: { kind: "video", sort: "addedAt", direction: "desc" },
    // `minRating` excludes the unrated, which would otherwise fill a "top rated" row with
    // items nobody has judged.
    topRated: { kind: "video", sort: "rating", direction: "desc", minRating: 1 },
    favorites: { kind: "video", favorite: true, sort: "addedAt", direction: "desc" },
    random: { kind: "video", sort: "random" },
    // §14j. Never opened is shuffled like "Something else", from a sample, so each visit is a
    // new handful of a backlog thousands long.
    neverOpened: { kind: "video", watched: "never", sort: "random" },
    // Longest unseen first; the never-viewed -- rated before views were recorded -- come last.
    lovedNotLately: {
        kind: "video",
        groups: [LOVED_GROUP],
        notSeenFor: LOVED_NOT_LATELY_DAYS,
        sort: "lastViewed",
        direction: "asc",
    },
    startedNotFinished: {
        kind: "video",
        watched: "started",
        sort: "lastViewed",
        direction: "desc",
    },
};

/**
 * How long a shuffled shelf keeps drawing from one sample, and how big the sample is.
 *
 * A shuffle reads every item the shelf's query matches -- an index walk the size of the
 * library, ~315 pages for the builtin shelf on the production replica (13k items) and growing
 * with it, where an ordered shelf reads a handful. Taking twenty shelves' worth from one
 * shuffle and drawing a fresh dozen from it on each visit keeps the shelf different every
 * time the page opens while paying for the walk once per ten minutes rather than per visit.
 *
 * What that costs: for up to ten minutes the sample can hold an item that has since stopped
 * matching the shelf's filter -- re-rated, re-tagged -- or miss one that has started. The
 * rules the grid enforces regardless of filter (listable, accessible, not hidden) are applied
 * again on every draw by `listByIds`, so a trashed or hidden item never shows.
 */
const SAMPLE_TTL_MS = 10 * 60_000;
const SAMPLE_SHELVES = 20;
/** Bounds the memory: a sample is a few hundred ids, and the oldest goes first. */
const samples = createTtlCache<string[]>(SAMPLE_TTL_MS, 64);

/** Looked up and kept in two halves, because the walk is a read that may cross an `await`. */
function* sampleFor(
    query: MediaQuery,
    auth: AuthContext,
    overlayUserId?: string
): ReadPlan<string[]> {
    const key = queryCacheKey(query, auth, overlayUserId);
    const cached = samples.peek(key);

    if (cached !== undefined) {
        return cached;
    }

    const ids = yield* read(
        "shuffledIds",
        query,
        auth.userId,
        auth.accessibleRootIds,
        query.limit * SAMPLE_SHELVES,
        Math.floor(Math.random() * 1_000_000),
        overlayUserId
    );

    samples.set(key, ids);

    return ids;
}

/**
 * What a shuffled shelf dealt each visit, by the seed the page sent.
 *
 * The Room refetches while it is open -- on returning to it, and on every live update while the
 * worker is busy -- and a fresh draw on each of those swapped the row for another while somebody
 * was looking at it. A visit keeps one seed for as long as it shows the page (`LibraryRoom`), so
 * a refetch is answered with the same items, re-read for their current state, rather than a new
 * hand. Held apart from the sample because the sample is replaced every ten minutes and a hand
 * drawn from the next one would be a different row.
 *
 * An hour, after which an open page is dealt again; a dozen ids an entry.
 */
const DEALT_TTL_MS = 60 * 60_000;
const dealt = createTtlCache<string[]>(DEALT_TTL_MS, 256);

/** `count` of `ids` in a random order, without disturbing the cached array. */
const draw = (ids: string[], count: number): string[] => {
    const pool = [...ids];

    for (let i = 0; i < Math.min(count, pool.length); i++) {
        const j = i + Math.floor(Math.random() * (pool.length - i));

        [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    return pool.slice(0, count);
};

function* runQuery(
    partial: Partial<MediaQuery>,
    limit: number,
    auth: AuthContext,
    seed: number | undefined,
    overlayUserId?: string
): ReadPlan<MediaListItem[]> {
    const query = {
        sort: "addedAt",
        direction: "desc",
        page: 0,
        ...partial,
        limit,
    } as MediaQuery;

    /**
     * A fresh draw per visit for a shuffled shelf.
     *
     * The grid holds its seed in the URL so paging stays stable; a shelf has no pages and is
     * meant to be different each time the page is opened, so it wants a new hand per visit --
     * and the same hand for every refetch within one (`dealt`).
     */
    if (query.sort === "random") {
        const dealtKey =
            seed === undefined ? null : `${queryCacheKey(query, auth, overlayUserId)}:${seed}`;
        let ids = dealtKey === null ? undefined : dealt.peek(dealtKey);

        if (ids === undefined) {
            ids = draw(yield* sampleFor(query, auth, overlayUserId), limit);

            if (dealtKey !== null) dealt.set(dealtKey, ids);
        }

        const rows = yield* read("listByIds", ids, auth.userId, auth.accessibleRootIds);

        return yield* listPage(rows, auth.userId);
    }

    return (yield* listMediaReads(query, auth, overlayUserId)).items;
}

/** A random video, from the sample "Something else" draws on, and as steady within a visit. */
function* drawItem(auth: AuthContext, seed: number | undefined): ReadPlan<MediaListItem | null> {
    // Spelled as `runQuery` spells the shelf's, so the two share one shuffle.
    const query = {
        sort: "addedAt",
        direction: "desc",
        page: 0,
        ...BUILTIN_QUERIES.random,
        limit: SHELF_TILES,
    } as MediaQuery;
    const key = seed === undefined ? null : `hero:item:${queryCacheKey(query, auth)}:${seed}`;
    let ids = key === null ? undefined : dealt.peek(key);

    if (ids === undefined) {
        // A few, because the sample can hold one that has since been trashed or hidden.
        ids = draw(yield* sampleFor(query, auth), 5);

        if (key !== null) dealt.set(key, ids);
    }

    const rows = yield* read("listByIds", ids, auth.userId, auth.accessibleRootIds);

    return (yield* listPage(rows.slice(0, 1), auth.userId))[0] ?? null;
}

/** How many films the reels run, and the fewest that make it reels rather than one picture. */
const REELS = 3;
const MIN_REELS = 2;

/**
 * The fewest frames a film needs to run as a reel. A clip of a few seconds indexes three or four,
 * and a strip of three repeating is a stutter rather than a film going past.
 */
const MIN_REEL_FRAMES = 12;

/** Drawn for the reels from the shuffle, more than needed: some will have no frames yet. */
const REEL_CANDIDATES = 8;

/**
 * The films beside the still's, from the sample "Something else" draws on, as steady within a
 * visit as the shelves are (`dealt`). Only ids: which have frames is asked each time, so a
 * film whose sprite job finishes during the visit is not held out of it.
 */
function* reelCandidates(auth: AuthContext, seed: number | undefined): ReadPlan<string[]> {
    const query = {
        sort: "addedAt",
        direction: "desc",
        page: 0,
        ...BUILTIN_QUERIES.random,
        limit: SHELF_TILES,
    } as MediaQuery;
    const key = seed === undefined ? null : `hero:reels:${queryCacheKey(query, auth)}:${seed}`;
    let ids = key === null ? undefined : dealt.peek(key);

    if (ids === undefined) {
        ids = draw(yield* sampleFor(query, auth), REEL_CANDIDATES);

        if (key !== null) dealt.set(key, ids);
    }

    return ids;
}

/**
 * The reels (§14): the film the viewer's still came from, then two more, each with enough frames
 * to run. Null until two can be shown, and the jumbotron is then the still or a video as before.
 */
function* reelsReads(
    auth: AuthContext,
    seed: number | undefined,
    still: { mediaId: string; atMs: number | null; label: string | null } | null
): ReadPlan<HeroReel[] | null> {
    const others = (yield* reelCandidates(auth, seed)).filter((id) => id !== still?.mediaId);
    const candidates = still ? [still.mediaId, ...others] : others;
    const tracks = new Map(
        (yield* read("spriteTracks", candidates))
            .filter((track) => (track.tileCount ?? 0) >= MIN_REEL_FRAMES)
            .map((track) => [track.mediaId, track])
    );
    const chosen = candidates.filter((id) => tracks.has(id)).slice(0, REELS);

    if (chosen.length < MIN_REELS) return null;

    // `listByIds` applies the rules every draw does -- listable, accessible, not hidden.
    const rows = yield* read("listByIds", chosen, auth.userId, auth.accessibleRootIds);
    const items = new Map((yield* listPage(rows, auth.userId)).map((item) => [item.id, item]));
    const reels = chosen.flatMap((id): HeroReel[] => {
        const item = items.get(id);
        const track = tracks.get(id);

        // Only a video has a scrubber track, so a film here is a video.
        if (!item || !track) return [];

        const isStill = still?.mediaId === id;

        return [
            {
                item,
                spriteVttUrl: artifactUrl(id, "spriteVtt", track.relPath, track.generatedAt),
                atMs: isStill ? still.atMs : null,
                stillLabel: isStill ? still.label : null,
            },
        ];
    });

    return reels.length >= MIN_REELS ? reels : null;
}

/** How many pictures the wall draws, and the fewest that make it a wall rather than one. */
const WALL_TILES = 40;
const MIN_WALL_TILES = 12;

/**
 * The wall (§14): the viewer's stills, the lead's first, topped up with covers -- recently viewed
 * first, whose pictures a NAS has most likely still cached, then the shuffle "Something else"
 * draws on. Every picture is held for the visit (`dealt`), so a refetch never reshuffles the
 * columns under somebody looking at them. Null until there are enough to fill one.
 */
function* wallReads(
    auth: AuthContext,
    seed: number | undefined,
    still: Capture | null
): ReadPlan<HomeHero | null> {
    let lead: HeroLead | null = still ? { type: "still", still } : null;

    if (!lead) {
        const item = yield* drawItem(auth, seed);

        if (!item) return null;
        lead = { type: "item", item };
    }

    const base = seed === undefined ? null : `hero:wall:${auth.userId}:${roomOf(auth)}:${seed}`;
    const keptStills = base === null ? undefined : dealt.peek(`${base}:stills`);
    const rows = yield* read(
        "drawCaptures",
        { userId: auth.userId, accessibleRootIds: auth.accessibleRootIds },
        WALL_TILES,
        keptStills ?? null
    );

    if (base !== null && keptStills === undefined) {
        dealt.set(
            `${base}:stills`,
            rows.map((row) => row.id)
        );
    }

    const stills = [
        ...(still ? [still] : []),
        ...rows
            .map((row) => toCapture(row, auth))
            .filter((each) => each.artifactId !== still?.artifactId),
    ].slice(0, WALL_TILES);
    const need = WALL_TILES - stills.length;
    let covers: MediaListItem[] = [];

    if (need > 0) {
        const keptCovers = base === null ? undefined : dealt.peek(`${base}:covers`);
        let ids = keptCovers;

        if (ids === undefined) {
            const viewed = yield* read(
                "listRecentlyViewed",
                auth.userId,
                auth.accessibleRootIds,
                need
            );
            const query = {
                sort: "addedAt",
                direction: "desc",
                page: 0,
                ...BUILTIN_QUERIES.random,
                limit: SHELF_TILES,
            } as MediaQuery;
            const shuffled = draw(yield* sampleFor(query, auth), need);

            ids = [...new Set([...viewed.map((row) => row.id), ...shuffled])].slice(0, need);

            if (base !== null) dealt.set(`${base}:covers`, ids);
        }

        // `listByIds` applies the rules every draw does -- listable, accessible, not hidden.
        const hydrated = yield* read("listByIds", ids, auth.userId, auth.accessibleRootIds);

        covers = (yield* listPage(hydrated, auth.userId)).filter((item) => item.coverUrl);
    }

    const tiles: HeroTile[] = [
        ...stills.map((each): HeroTile => ({
            key: each.artifactId,
            source: "still",
            mediaId: each.mediaId,
            title: each.mediaTitle,
            url: each.url,
            width: each.width,
            height: each.height,
            atMs: each.atMs,
        })),
        ...covers.map((item): HeroTile => ({
            key: item.id,
            source: "cover",
            mediaId: item.id,
            title: item.title,
            url: item.coverUrl!,
            width: item.width,
            height: item.height,
            atMs: null,
        })),
    ];

    return tiles.length >= MIN_WALL_TILES ? { type: "wall", tiles, lead } : null;
}

/**
 * The jumbotron (§14): the kind `HERO_STYLE` picks -- the wall or the reels -- around one of the
 * viewer's own stills, else a random video. Until there is enough for that kind, the still or the
 * video alone. Drawn once a visit (`seed`), so a refetch does not change the picture under
 * somebody looking at it; a still discarded meanwhile is drawn again, and a first still taken
 * meanwhile replaces the video.
 */
function* heroReads(auth: AuthContext, seed: number | undefined): ReadPlan<HomeHero | null> {
    const key = seed === undefined ? null : `hero:still:${auth.userId}:${roomOf(auth)}:${seed}`;
    const kept = key === null ? undefined : dealt.peek(key);
    const row = yield* read(
        "drawCapture",
        { userId: auth.userId, accessibleRootIds: auth.accessibleRootIds },
        kept?.[0] ?? null
    );

    if (row && key !== null && kept?.[0] !== row.id) dealt.set(key, [row.id]);

    const still = row ? toCapture(row, auth) : null;

    switch (HERO_STYLE) {
        case "wall": {
            const wall = yield* wallReads(auth, seed, still);

            if (wall) return wall;
            break;
        }
        case "reels": {
            const reels = yield* reelsReads(auth, seed, row);

            if (reels) return { type: "reels", reels };
            break;
        }
    }

    if (still) return { type: "still", still };

    const item = yield* drawItem(auth, seed);

    return item ? { type: "item", item } : null;
}

/** An empty shelf that says why it is empty, rather than a blank row with no explanation. */
const unavailable = (key: string, title: string, shelf: Shelf, reason: string): ResolvedShelf => ({
    key,
    title,
    shelf,
    items: [],
    unavailable: reason,
});

function* resolveShelf(
    shelf: Shelf,
    index: number,
    auth: AuthContext,
    seed: number | undefined
): ReadPlan<ResolvedShelf> {
    if (shelf.source === "builtin") {
        const key = `${index}:builtin:${shelf.builtin}`;
        const title = shelf.title ?? BUILTIN_TITLES[shelf.builtin];

        let items: MediaListItem[];

        if (shelf.builtin === "recentlyViewed") {
            const rows = yield* read(
                "listRecentlyViewed",
                auth.userId,
                auth.accessibleRootIds,
                shelf.limit
            );

            items = yield* listPage(rows, auth.userId);
        } else {
            items = yield* runQuery(BUILTIN_QUERIES[shelf.builtin], shelf.limit, auth, seed);
        }

        return { key, title, shelf, items, unavailable: null };
    }

    if (shelf.source === "filter") {
        const key = `${index}:filter:${shelf.filterId}`;
        const found = findSavedQuery(shelf.filterId, auth);

        /**
         * A filter that was shared and then made private again is reported exactly as a
         * deleted one, for the same reason a playlist is: from here the two are the same
         * fact, and telling them apart would say more about the owner than this viewer is
         * entitled to know.
         */
        if (!found) {
            return unavailable(
                key,
                shelf.title ?? "Saved filter",
                shelf,
                "This filter is no longer available"
            );
        }

        const title = shelf.title ?? found.row.name;
        /**
         * Validated, as the filter's own page validates it. A bare `JSON.parse` trusted the
         * stored shape, and a filter whose groups the schema now rejects would have reached
         * the SQL builder as whatever it happened to contain.
         */
        if (!found.query) {
            return unavailable(key, title, shelf, "This filter can no longer be read");
        }

        return {
            key,
            title,
            shelf,
            // Whose ratings this asks about is the filter's business, not the shelf's.
            items: yield* runQuery(found.query, shelf.limit, auth, seed, found.overlayUserId),
            unavailable: null,
        };
    }

    if (shelf.source === "playlist") {
        const key = `${index}:playlist:${shelf.playlistId}`;
        const row = playlistRepo.findSummary(shelf.playlistId);

        /**
         * A playlist shared and then made private again leaves a shelf pointing at something
         * the viewer may no longer see. Reported the same way as a deleted one, because from
         * here the two are the same fact and distinguishing them would say more about the
         * owner's choices than this viewer is entitled to know.
         */
        if (
            !row ||
            !inRoom(row, auth) ||
            (row.ownerId !== auth.userId && row.visibility !== "shared")
        ) {
            return unavailable(
                key,
                shelf.title ?? "Playlist",
                shelf,
                "This playlist is no longer available"
            );
        }

        const ids = playlistRepo.listItemIds(shelf.playlistId, shelf.limit, 0);
        const rows = yield* read("listByIds", ids, auth.userId, auth.accessibleRootIds);

        return {
            key,
            title: shelf.title ?? row.name,
            shelf,
            items: yield* listPage(rows, auth.userId),
            unavailable: null,
        };
    }

    const key = `${index}:tag:${shelf.tagId}`;
    const tag = tagRepo.findById(shelf.tagId);

    if (!tag) {
        return unavailable(key, shelf.title ?? "Tag", shelf, "This tag was deleted");
    }

    // Another room's tag is not named here (§21), and would fill nothing: its items are not
    // among this room's.
    if (!inRoom(tag, auth)) {
        return unavailable(key, shelf.title ?? "Tag", shelf, "This tag is not in this room");
    }

    return {
        key,
        title: shelf.title ?? tag.name,
        shelf,
        // The videos, like the builtin shelves and like the grid its "see all" opens.
        items: yield* runQuery(
            { kind: "video", tags: [shelf.tagId], sort: "addedAt", direction: "desc" },
            shelf.limit,
            auth,
            seed
        ),
        unavailable: null,
    };
}

const safeJson = (raw: string): unknown => {
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
};

/**
 * The layout this account is using, and whether it is their own.
 *
 * A user with no row inherits the admin default *by reference*: the absence keeps tracking
 * the default as an admin changes it, where copying the default in at signup would freeze
 * every account on whatever it happened to be that day.
 */
const layoutFor = (auth: AuthContext): { layout: HomeLayout; isDefault: boolean } => {
    const own = homeLayoutRepo.find(auth.userId, roomOf(auth));

    if (own) {
        const parsed = homeLayoutSchema.safeParse(safeJson(own));

        if (parsed.success) {
            return { layout: parsed.data, isDefault: false };
        }
        // Falls through to the default. A layout that no longer parses is a home page that
        // cannot render at all, and an empty one would leave nothing to click to fix it.
    }

    return { layout: adminDefaultLayout(), isDefault: true };
};

/**
 * The default an admin set, through the one settings surface rather than a private key (§12b).
 *
 * `loadAdminSettings` already falls back to `DEFAULT_HOME_LAYOUT` for a missing or unreadable
 * value, so there is nothing to re-check here.
 */
const adminDefaultLayout = (): HomeLayout => loadAdminSettings().homeLayout;

/**
 * The most shelves a home page may carry, layout and pinned filters together.
 *
 * `homeLayoutSchema` already caps a stored layout at 20. Appending to it could exceed that,
 * and a home page of forty rows is a scroll rather than a front door — so the same limit
 * applies to the result, not only to the part of it somebody typed.
 */
const MAX_SHELVES = 20;

/**
 * Pinned saved filters, as shelves (§14b).
 *
 * Pinning is one gesture with one meaning: this is a way of looking at the library that I
 * reach for. The sidebar honours it by listing the filter, and the front door honours it by
 * showing what is in it. Requiring a second, separate act to put a filter on Home would make
 * "pinned" mean two different things depending on which surface you asked.
 *
 * Appended rather than merged into the stored layout, and skipped where the layout already
 * names the filter. An explicit entry is somebody's arrangement -- their title, their limit,
 * their position -- and it must win over one generated from a flag.
 *
 * Only the viewer's own pinned filters. `pinned` lives on the filter rather than per viewer,
 * so a filter shared by someone else carries *their* pin, and inheriting it would rearrange
 * your front door because somebody else tidied theirs.
 */
const pinnedFilterShelves = (layout: HomeLayout, auth: AuthContext): Shelf[] => {
    const alreadyPlaced = new Set(
        layout.filter((shelf) => shelf.source === "filter").map((shelf) => shelf.filterId)
    );

    return savedFilterRepo
        .listVisibleTo(auth.userId, roomOf(auth))
        .filter(
            (row) => row.pinned === 1 && row.userId === auth.userId && !alreadyPlaced.has(row.id)
        )
        .sort((left, right) => left.position - right.position)
        .map((row): Shelf => ({ source: "filter", filterId: row.id, limit: SHELF_TILES }));
};

/**
 * Every shelf, read inside one deferred transaction (§20).
 *
 * Not for consistency — for the page cache. In WAL mode SQLite discards a connection's whole
 * cache at the start of any read transaction that finds the database changed since its last
 * one, and outside a transaction every statement is its own. With the worker committing
 * several times a second, each shelf began from an empty cache and re-read from disk the index
 * levels, overlay rows and tile joins the shelf before it had just read; under one snapshot
 * they are read once. Deferred, never the web process's default `IMMEDIATE` (db.ts): a read
 * must not take the write lock. Holding the snapshot only delays a checkpoint past this point,
 * for as long as the page takes to build.
 */
function* homeReads(auth: AuthContext, seed?: number): ReadPlan<HomeResponse> {
    const { layout, isDefault } = layoutFor(auth);
    const shelves = [...layout, ...pinnedFilterShelves(layout, auth)].slice(0, MAX_SHELVES);
    const hero = yield* heroReads(auth, seed);
    const resolved: ResolvedShelf[] = [];

    for (const [index, shelf] of shelves.entries()) {
        resolved.push(yield* resolveShelf(shelf, index, auth, seed));
    }

    return {
        hero,
        /**
         * The household default is one layout for every room, so a shelf in it can name
         * another room's playlist, view or tag (§21). Inherited rather than arranged, it
         * is left out where it cannot be shown -- an "unavailable" row would still carry
         * the title it was given -- while a shelf somebody placed themselves stays, so
         * they can see it and take it off.
         */
        shelves: isDefault
            ? resolved.filter((row) => row.unavailable === null || row.shelf.source === "builtin")
            : resolved,
        isDefault,
    };
}

/** The home page here, under one deferred snapshot: after a layout save, and in tests. */
export const getHome = (auth: AuthContext, seed?: number): HomeResponse =>
    db.transaction((): HomeResponse => runNow(homeReads(auth, seed))).deferred();

/** The home page with its reads on a reader thread, one snapshot there, for the GET route. */
export const getHomeOffThread = (auth: AuthContext, seed?: number): Promise<HomeResponse> =>
    runOffThread(homeReads(auth, seed));

export const saveHomeLayout = (layout: HomeLayout, auth: AuthContext): void => {
    homeLayoutRepo.save(auth.userId, roomOf(auth), JSON.stringify(layout));
};

/** Going back to the inherited default, which is deleting the row rather than copying it in. */
export const resetHomeLayout = (auth: AuthContext): void => {
    homeLayoutRepo.clear(auth.userId, roomOf(auth));
};
