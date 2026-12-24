import { createHash } from "node:crypto";

import {
    homeLayoutSchema,
    LOVED_GROUP,
    LOVED_NOT_LATELY_DAYS,
    SHELF_TILES,
    type BuiltinShelf,
    type Capture,
    type HeroReel,
    type HeroTile,
    type HomeHero,
    type HomeHeroResponse,
    type HomeLayout,
    type HomeResponse,
    type MediaListItem,
    type MediaQuery,
    type ResolvedShelf,
    type Shelf,
} from "@private-stock/core";
import {
    db,
    homeDeckRepo,
    homeLayoutRepo,
    playlistRepo,
    read,
    runNow,
    runOffThread,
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
 * loading. The jumbotron is a request of its own beside it (`getHeroOffThread`): its band is a
 * fixed height, so whichever arrives first moves nothing.
 *
 * Each shelf returns a few dozen rows at most, but what it *reads* to find them is another
 * matter on the NAS, where a statement costs the pages it touches (§20). Ordered shelves walk
 * an index and stop at their limit; a shuffled one cannot stop early, because a fair shuffle
 * has to see the whole matching set. So shuffled shelves, and the wall, draw from decks shuffled
 * earlier (`deckOf`) instead of walking the library while somebody waits. What a deck decides is
 * only *which*: every item drawn is checked and read again as it is now.
 *
 * Both are read plans (§20 "Reads off the thread"), and the routes run them on a reader: cold,
 * one shelf's twenty-four rows were a 2.2 s statement on the web's one thread (`[stall]`,
 * 2026-11-28), and every cover and API call waited behind it. The small lookups between reads --
 * the layout, a saved filter, a playlist's summary -- stay here.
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
    favorites: { kind: "video", favorite: "yes", sort: "addedAt", direction: "desc" },
    random: { kind: "video", sort: "random" },
    // §14j. Never opened is shuffled like "Something else", from a sample, so each visit is a
    // new handful of a backlog thousands long.
    neverOpened: { kind: "video", watched: "never", sort: "random" },
    // Shuffled (2026-12-24): longest unseen first showed the same row until one was watched.
    lovedNotLately: {
        kind: "video",
        groups: [LOVED_GROUP],
        notSeenFor: LOVED_NOT_LATELY_DAYS,
        sort: "random",
    },
    startedNotFinished: {
        kind: "video",
        watched: "started",
        sort: "lastViewed",
        direction: "desc",
    },
};

/** One opening of the page: who, the seed that names the visit, and the decks it wants renewed. */
interface Visit {
    auth: AuthContext;
    seed: number | undefined;
    renewals: Map<string, Renewal>;
}

const visitOf = (auth: AuthContext, seed: number | undefined): Visit => ({
    auth,
    seed,
    renewals: new Map(),
});

/** A deck to write once the visit has been answered: dealt during it, or still to be dealt. */
interface Renewal {
    deal: () => ReadPlan<unknown[]>;
    dealt: unknown[] | null;
}

/**
 * How old a deck may be before a visit has it shuffled again, and how much it holds.
 *
 * A shuffle reads every item the shelf's query matches -- an index walk the size of the library,
 * 7.8 s of a 21 s Home on the NAS after a quiet night (2026-12-24), when the sample was held in
 * memory for ten minutes and a first visit always paid for it again. So the deck is a row, a
 * visit draws from it however old it is, and one older than this is renewed after the page has
 * been answered, for the visit after. Twenty shelves' worth, so each visit's draw is a new
 * handful even between renewals.
 */
const DECK_FRESH_MS = 10 * 60_000;
const DECK_SHELVES = 20;

/**
 * How long after the page a deck is renewed. The covers and the first thing opened come first:
 * nobody is waiting for the next visit's shuffle.
 */
const RENEW_AFTER_MS = 15_000;

/** Drawn beyond what is shown, for the ones that no longer match. */
const SPARES = 12;

/** Decks being renewed now, so two refetches do not shuffle twice. */
const renewing = new Set<string>();

const parseCards = <T>(raw: string): T[] => {
    const cards = safeJson(raw);

    return Array.isArray(cards) ? (cards as T[]) : [];
};

/**
 * The deck `name` stands for, dealt now only if there is none, or if one past its freshness
 * holds fewer than `enough`: a small deck may be a library that has since filled up.
 *
 * `checked` when the cards were read a moment ago and need no second look.
 */
function* deckOf<T>(
    visit: Visit,
    name: string,
    enough: number,
    deal: () => ReadPlan<T[]>
): ReadPlan<{ cards: T[]; checked: boolean }> {
    const { userId } = visit.auth;
    const deck = createHash("sha256").update(name).digest("hex");
    const already = visit.renewals.get(deck)?.dealt;

    if (already) return { cards: already as T[], checked: true };

    const kept = yield* read("homeDeck", userId, deck);

    if (kept) {
        const cards = parseCards<T>(kept.cardsJson);
        const fresh = Date.now() - kept.dealtAt < DECK_FRESH_MS;

        if (fresh || cards.length >= enough) {
            if (!fresh) visit.renewals.set(deck, { deal, dealt: null });

            return { cards, checked: false };
        }
    }

    const dealt = yield* deal();

    visit.renewals.set(deck, { deal, dealt });

    return { cards: dealt, checked: true };
}

const saveDeck = (userId: string, deck: string, cards: unknown[]): void =>
    homeDeckRepo.save(userId, deck, JSON.stringify(cards), Date.now());

const renew = async (userId: string, deck: string, deal: Renewal["deal"]): Promise<void> => {
    try {
        saveDeck(userId, deck, await runOffThread(deal()));
    } catch (error) {
        // The old deck stays, and the next visit asks again.
        console.warn(`[home] deck: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
        renewing.delete(deck);
    }
};

/**
 * Keeps what the visit dealt and has its old decks shuffled again, once it has been answered.
 *
 * After, and never inside, the page's own transaction: that one is a read, and a write in it
 * would be refused whenever the worker had committed since (db.ts). Never throws: a deck that
 * could not be kept costs the next visit a shuffle, not this one its page.
 */
const settleDecks = ({ auth, renewals }: Visit): void => {
    for (const [deck, { deal, dealt }] of renewals) {
        if (dealt) {
            try {
                saveDeck(auth.userId, deck, dealt);
            } catch (error) {
                console.warn(
                    `[home] deck: ${error instanceof Error ? error.message : String(error)}`
                );
            }
        } else if (!renewing.has(deck)) {
            renewing.add(deck);
            setTimeout(() => void renew(auth.userId, deck, deal), RENEW_AFTER_MS).unref();
        }
    }
};

/** `count` of `cards` in a random order, without disturbing the deck. */
const draw = <T>(cards: T[], count: number): T[] => {
    const pool = [...cards];

    for (let i = 0; i < Math.min(count, pool.length); i++) {
        const j = i + Math.floor(Math.random() * (pool.length - i));

        [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    return pool.slice(0, count);
};

/**
 * `count` items the query matches now, at random: drawn from its deck, and checked against the
 * query itself, so an item rated, watched, tagged or hidden since the deck was dealt is passed
 * over for the next one.
 */
function* drawMatching(
    visit: Visit,
    query: MediaQuery,
    count: number,
    overlayUserId?: string
): ReadPlan<string[]> {
    const { auth } = visit;
    const { cards, checked } = yield* deckOf<string>(
        visit,
        queryCacheKey(query, auth, overlayUserId),
        count,
        () =>
            read(
                "shuffledIds",
                query,
                auth.userId,
                auth.accessibleRootIds,
                query.limit * DECK_SHELVES,
                Math.floor(Math.random() * 1_000_000),
                overlayUserId
            )
    );

    if (checked) return draw(cards, count);

    const pool = draw(cards, cards.length);
    const step = count + SPARES;
    const drawn: string[] = [];

    for (let at = 0; at < pool.length && drawn.length < count; at += step) {
        const matching = yield* read(
            "matchingIds",
            query,
            auth.userId,
            auth.accessibleRootIds,
            pool.slice(at, at + step),
            overlayUserId
        );

        drawn.push(...matching.map((row) => row.id));
    }

    return drawn.slice(0, count);
}

/**
 * What a shuffled shelf dealt each visit, by the seed the page sent.
 *
 * The Room refetches while it is open -- on returning to it, and on every live update while the
 * worker is busy -- and a fresh draw on each of those swapped the row for another while somebody
 * was looking at it. A visit keeps one seed for as long as it shows the page (`LibraryRoom`), so
 * a refetch is answered with the same items, re-read for their current state, rather than a new
 * hand. Held apart from the deck because every draw from that is a different row.
 *
 * An hour, after which an open page is dealt again; a dozen ids an entry.
 */
const DEALT_TTL_MS = 60 * 60_000;
const dealt = createTtlCache<string[]>(DEALT_TTL_MS, 256);

function* runQuery(
    partial: Partial<MediaQuery>,
    limit: number,
    visit: Visit,
    overlayUserId?: string
): ReadPlan<MediaListItem[]> {
    const { auth, seed } = visit;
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
            ids = yield* drawMatching(visit, query, limit, overlayUserId);

            if (dealtKey !== null) dealt.set(dealtKey, ids);
        }

        const rows = yield* read("listByIds", ids, auth.userId, auth.accessibleRootIds);

        return yield* listPage(rows, auth.userId);
    }

    return (yield* listMediaReads(query, auth, overlayUserId)).items;
}

/** "Something else", spelled as `runQuery` spells it, so the jumbotron draws from its deck. */
const RANDOM_QUERY = {
    sort: "addedAt",
    direction: "desc",
    page: 0,
    ...BUILTIN_QUERIES.random,
    limit: SHELF_TILES,
} as MediaQuery;

/** A random video, from the deck "Something else" draws on, and as steady within a visit. */
function* drawItem(visit: Visit): ReadPlan<MediaListItem | null> {
    const { auth, seed } = visit;
    const query = RANDOM_QUERY;
    const key = seed === undefined ? null : `hero:item:${queryCacheKey(query, auth)}:${seed}`;
    let ids = key === null ? undefined : dealt.peek(key);

    if (ids === undefined) {
        // A few, because one can be trashed or hidden while the visit holds it.
        ids = yield* drawMatching(visit, query, 5);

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
 * The films beside the still's, from the deck "Something else" draws on, as steady within a
 * visit as the shelves are (`dealt`). Only ids: which have frames is asked each time, so a
 * film whose sprite job finishes during the visit is not held out of it.
 */
function* reelCandidates(visit: Visit): ReadPlan<string[]> {
    const { auth, seed } = visit;
    const query = RANDOM_QUERY;
    const key = seed === undefined ? null : `hero:reels:${queryCacheKey(query, auth)}:${seed}`;
    let ids = key === null ? undefined : dealt.peek(key);

    if (ids === undefined) {
        ids = yield* drawMatching(visit, query, REEL_CANDIDATES);

        if (key !== null) dealt.set(key, ids);
    }

    return ids;
}

/**
 * The reels (§14): the film the viewer's still came from, then two more, each with enough frames
 * to run. Null until two can be shown, and the jumbotron is then the still or a video as before.
 */
function* reelsReads(
    visit: Visit,
    still: { mediaId: string; atMs: number | null; label: string | null } | null
): ReadPlan<HeroReel[] | null> {
    const { auth } = visit;
    const others = (yield* reelCandidates(visit)).filter((id) => id !== still?.mediaId);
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

/** Stills in the wall's deck: three walls' worth, so each visit's is a different one. */
const WALL_DECK = 120;

/**
 * A still as the wall's deck keeps it: the picture, its shape and its moment, none of which
 * change once it is taken. Its film's name does, and is read again each time.
 */
type WallStill = Pick<HeroTile, "mediaId" | "url" | "width" | "height" | "atMs"> & { id: string };

const toWallStill = (still: Capture): WallStill => ({
    id: still.artifactId,
    mediaId: still.mediaId,
    url: still.url,
    width: still.width,
    height: still.height,
    atMs: still.atMs,
});

/** The wall's stills for a visit, as `dealt` holds the shelves'. */
const dealtWalls = createTtlCache<WallStill[]>(DEALT_TTL_MS, 64);

/**
 * The viewer's stills for the wall, at most `WALL_TILES`, each still there and still showable.
 *
 * Drawn from a deck of their pictures (§20 "Home draws from decks"), so a visit reads only what
 * can have changed (`showableCaptures`).
 */
function* wallStills(visit: Visit, key: string | null): ReadPlan<HeroTile[]> {
    const { auth } = visit;
    const scope = { userId: auth.userId, accessibleRootIds: auth.accessibleRootIds };
    let hand = key === null ? undefined : dealtWalls.peek(key);

    if (hand === undefined) {
        const { cards } = yield* deckOf<WallStill>(
            visit,
            JSON.stringify(["wall", auth.accessibleRootIds]),
            WALL_TILES,
            function* () {
                const rows = yield* read("drawCaptures", scope, WALL_DECK);

                return rows.map((row) => toWallStill(toCapture(row, auth)));
            }
        );

        hand = draw(cards, WALL_TILES + SPARES);
    }

    const titles = new Map(
        (yield* read("showableCaptures", scope, hand)).map((row) => [row.id, row.mediaTitle])
    );
    const shown = hand.filter((still) => titles.has(still.id)).slice(0, WALL_TILES);

    if (key !== null) dealtWalls.set(key, shown);

    return shown.map(({ id, ...picture }) => ({
        key: id,
        source: "still",
        title: titles.get(id) ?? "Untitled",
        ...picture,
    }));
}

/**
 * The wall (§14): the viewer's stills, topped up with covers -- recently viewed first, whose
 * pictures a NAS has most likely still cached, then the deck "Something else" draws on. Every
 * picture is held for the visit, so a refetch never reshuffles the columns under somebody
 * looking at them. Null until there are enough to fill one.
 */
function* wallReads(visit: Visit): ReadPlan<HomeHero | null> {
    const { auth, seed } = visit;
    const base = seed === undefined ? null : `hero:wall:${auth.userId}:${roomOf(auth)}:${seed}`;
    const stills = yield* wallStills(visit, base);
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
            const shuffled = yield* drawMatching(visit, RANDOM_QUERY, need);

            ids = [...new Set([...viewed.map((row) => row.id), ...shuffled])].slice(0, need);

            if (base !== null) dealt.set(`${base}:covers`, ids);
        }

        // `listByIds` applies the rules every draw does -- listable, accessible, not hidden.
        const hydrated = yield* read("listByIds", ids, auth.userId, auth.accessibleRootIds);

        covers = (yield* listPage(hydrated, auth.userId)).filter((item) => item.coverUrl);
    }

    const tiles: HeroTile[] = [
        ...stills,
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

    return tiles.length >= MIN_WALL_TILES ? { type: "wall", tiles } : null;
}

/**
 * The jumbotron (§14): the kind `HERO_STYLE` picks -- the wall, or the reels around one of the
 * viewer's own stills. Until there is enough for that kind, one still alone, else a random video.
 * Drawn once a visit (`seed`), so a refetch does not change the picture under somebody looking at
 * it; a still discarded meanwhile is drawn again, and a first still taken meanwhile replaces the
 * video.
 */
function* heroReads(visit: Visit): ReadPlan<HomeHero | null> {
    const { auth, seed } = visit;

    if (HERO_STYLE === "wall") {
        const wall = yield* wallReads(visit);

        if (wall) return wall;
    }

    const key = seed === undefined ? null : `hero:still:${auth.userId}:${roomOf(auth)}:${seed}`;
    const kept = key === null ? undefined : dealt.peek(key);
    const row = yield* read(
        "drawCapture",
        { userId: auth.userId, accessibleRootIds: auth.accessibleRootIds },
        kept?.[0] ?? null
    );

    if (row && key !== null && kept?.[0] !== row.id) dealt.set(key, [row.id]);

    if (HERO_STYLE === "reels") {
        const reels = yield* reelsReads(visit, row);

        if (reels) return { type: "reels", reels };
    }

    if (row) return { type: "still", still: toCapture(row, auth) };

    const item = yield* drawItem(visit);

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

function* resolveShelf(shelf: Shelf, index: number, visit: Visit): ReadPlan<ResolvedShelf> {
    const { auth } = visit;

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
            items = yield* runQuery(BUILTIN_QUERIES[shelf.builtin], shelf.limit, visit);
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
            items: yield* runQuery(found.query, shelf.limit, visit, found.overlayUserId),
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
            visit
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
function* homeReads(visit: Visit): ReadPlan<HomeResponse> {
    const { layout, isDefault } = layoutFor(visit.auth);
    const resolved: ResolvedShelf[] = [];

    for (const [index, shelf] of layout.entries()) {
        resolved.push(yield* resolveShelf(shelf, index, visit));
    }

    return {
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
export const getHome = (auth: AuthContext, seed?: number): HomeResponse => {
    const visit = visitOf(auth, seed);
    const home = db.transaction((): HomeResponse => runNow(homeReads(visit))).deferred();

    settleDecks(visit);

    return home;
};

/** The home page with its reads on a reader thread, one snapshot there, for the GET route. */
export const getHomeOffThread = async (auth: AuthContext, seed?: number): Promise<HomeResponse> => {
    const visit = visitOf(auth, seed);
    const home = await runOffThread(homeReads(visit));

    settleDecks(visit);

    return home;
};

/** The jumbotron, the same way. */
export const getHeroOffThread = async (
    auth: AuthContext,
    seed?: number
): Promise<HomeHeroResponse> => {
    const visit = visitOf(auth, seed);
    const hero = await runOffThread(heroReads(visit));

    settleDecks(visit);

    return { hero };
};

export const saveHomeLayout = (layout: HomeLayout, auth: AuthContext): void => {
    homeLayoutRepo.save(auth.userId, roomOf(auth), JSON.stringify(layout));
};

/** Going back to the inherited default, which is deleting the row rather than copying it in. */
export const resetHomeLayout = (auth: AuthContext): void => {
    homeLayoutRepo.clear(auth.userId, roomOf(auth));
};
