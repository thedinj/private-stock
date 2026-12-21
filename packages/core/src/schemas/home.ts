import { z } from "zod";

import { captureSchema } from "./captures.js";
import type { FilterGroup } from "./filterLogic.js";
import { mediaListItemSchema } from "./media.js";

/**
 * The home page, as an ordered list of shelves (§6).
 *
 * A shelf is a *reference* to something that produces items — a builtin, a saved filter, a
 * playlist, a tag — never a copy of the items themselves. So a shelf built on a saved filter
 * changes when the filter does, and none of this has to be rebuilt when the library grows.
 *
 * The layout is per user. An admin sets the default that accounts inherit; see
 * `home.defaultLayout` in the settings surface (§12b).
 */

export const builtinShelfSchema = z.enum([
    /** Items this viewer has watched or looked at, most recent first. */
    "recentlyViewed",
    "recentlyAdded",
    "topRated",
    "favorites",
    /** A different handful each time the page is opened — the point is to be surprised. */
    "random",
    /** Videos this viewer has never opened, a fresh handful each visit (§14j). */
    "neverOpened",
    /** Loved -- hearted, or four stars and up -- and not seen for two months (§14j). */
    "lovedNotLately",
    /** Opened, or tasted, and not watched; the most recent first (§14j). */
    "startedNotFinished",
]);

/**
 * How long "loved, not seen lately" waits (§14j). Two months rather than three: history began in
 * late September 2026, so at three months nothing could be old enough yet.
 */
export const LOVED_NOT_LATELY_DAYS = 60;

/** The loved half of that shelf: a heart, or four stars and up. One group, matched by any. */
export const LOVED_GROUP: FilterGroup = {
    match: "any",
    rules: [{ t: "rating", min: 4 }, { t: "favorite" }],
};
export type BuiltinShelf = z.infer<typeof builtinShelfSchema>;

/**
 * How many items a shelf carries unless its layout says fewer.
 *
 * More than any screen shows. A shelf is drawn as whole rows -- two, three on a phone -- with
 * the rest clipped (`TileGrid`), so it has to bring enough to fill those rows at the widest
 * width: twelve columns of the grid, a content area about 2,400 pixels across. A dozen was two
 * rows of six, and left a stray pair under five. Still a row, not a page: the shelf links onward
 * for the rest.
 */
export const SHELF_TILES = 24;

/** A ceiling: a layout can ask for fewer, never for more than the rows can show. */
const shelfLimit = z.coerce.number().int().min(1).max(SHELF_TILES).default(SHELF_TILES);

/**
 * A title the user chose, overriding the one the shelf would name itself.
 *
 * Optional throughout: a shelf on a saved filter is called after the filter, and repeating
 * that name into the layout would leave the two able to disagree after a rename.
 */
const shelfTitle = z.string().trim().min(1).max(100).optional();

export const shelfSchema = z.discriminatedUnion("source", [
    z.object({
        source: z.literal("builtin"),
        builtin: builtinShelfSchema,
        title: shelfTitle,
        limit: shelfLimit,
    }),
    z.object({
        source: z.literal("filter"),
        filterId: z.string(),
        title: shelfTitle,
        limit: shelfLimit,
    }),
    z.object({
        source: z.literal("playlist"),
        playlistId: z.string(),
        title: shelfTitle,
        limit: shelfLimit,
    }),
    z.object({
        source: z.literal("tag"),
        tagId: z.string(),
        title: shelfTitle,
        limit: shelfLimit,
    }),
]);
export type Shelf = z.infer<typeof shelfSchema>;

export const homeLayoutSchema = z.array(shelfSchema).max(20);
export type HomeLayout = z.infer<typeof homeLayoutSchema>;

/**
 * What a new account sees before anyone has configured anything.
 *
 * Deliberately modest and entirely builtin: it must work on a library with no tags, no
 * playlists and no saved filters, which is precisely the state of a library on the day it is
 * first scanned.
 *
 * What is new leads, rather than what was just watched.
 */
export const DEFAULT_HOME_LAYOUT: HomeLayout = [
    { source: "builtin", builtin: "recentlyAdded", limit: SHELF_TILES },
    { source: "builtin", builtin: "recentlyViewed", limit: SHELF_TILES },
    // What has gone unseen (§14j), above the favourites: the library is mostly never opened,
    // and these are the ways back into it.
    { source: "builtin", builtin: "neverOpened", limit: SHELF_TILES },
    { source: "builtin", builtin: "lovedNotLately", limit: SHELF_TILES },
    { source: "builtin", builtin: "startedNotFinished", limit: SHELF_TILES },
    { source: "builtin", builtin: "favorites", limit: SHELF_TILES },
    { source: "builtin", builtin: "random", limit: SHELF_TILES },
];

export const resolvedShelfSchema = z.object({
    /** Stable within a response, so the client can key rows without inventing an id. */
    key: z.string(),
    title: z.string(),
    /**
     * The descriptor this row was built from, carried back with it.
     *
     * So a client can link onward — "see all" — without the server inventing a URL for a page
     * it knows nothing about. The shelf is the query; where that query is shown is the UI's
     * business.
     */
    shelf: shelfSchema,
    items: z.array(mediaListItemSchema),
    /**
     * Why a shelf is empty, when it is empty for a reason worth saying.
     *
     * A deleted saved filter or playlist leaves a shelf that can never fill, and a row that
     * is simply blank gives no way to find out why or to remove it.
     */
    unavailable: z.string().nullable(),
});
export type ResolvedShelf = z.infer<typeof resolvedShelfSchema>;

/**
 * One film on the jumbotron's reels (§14): its frames, read from its scrubber track, run past as
 * a strip.
 */
export const heroReelSchema = z.object({
    item: mediaListItemSchema,
    /** The scrubber track (§9) the strip's frames are cut from, versioned. */
    spriteVttUrl: z.string(),
    /** Where the viewer's still was taken, on the reel dealt for it; null on the others. */
    atMs: z.number().nullable(),
    /** The still's own label, when it has one. */
    stillLabel: z.string().nullable(),
});
export type HeroReel = z.infer<typeof heroReelSchema>;

/** One picture on the jumbotron's wall (§14): one of the viewer's stills, or an item's cover. */
export const heroTileSchema = z.object({
    /** The still's artifact id, or the item's id for a cover: unique on one wall. */
    key: z.string(),
    source: z.enum(["still", "cover"]),
    mediaId: z.string(),
    title: z.string(),
    /** Grid-sized: a capture's rendering, or the item's cover. */
    url: z.string(),
    width: z.number().nullable(),
    height: z.number().nullable(),
    /** Where a still was taken, which a click on it opens at; null for a cover. */
    atMs: z.number().nullable(),
});
export type HeroTile = z.infer<typeof heroTileSchema>;

const stillHeroSchema = z.object({ type: z.literal("still"), still: captureSchema });
const itemHeroSchema = z.object({ type: z.literal("item"), item: mediaListItemSchema });

/**
 * The one thing the jumbotron offers, whatever it draws around it: one of the viewer's stills,
 * which Play opens at its moment, or a random video for somebody with none.
 */
export const heroLeadSchema = z.discriminatedUnion("type", [stillHeroSchema, itemHeroSchema]);
export type HeroLead = z.infer<typeof heroLeadSchema>;

/**
 * The jumbotron (§14). Which of the two built kinds a room runs -- a wall of stills drifting
 * down, or three films as reels of their own frames -- is the web app's `HERO_STYLE`. Until
 * there is enough to draw either, the lead alone: one of the viewer's stills, or a random video.
 */
export const homeHeroSchema = z.discriminatedUnion("type", [
    z.object({ type: z.literal("wall"), tiles: z.array(heroTileSchema), lead: heroLeadSchema }),
    z.object({ type: z.literal("reels"), reels: z.array(heroReelSchema) }),
    stillHeroSchema,
    itemHeroSchema,
]);
export type HomeHero = z.infer<typeof homeHeroSchema>;

export const homeResponseSchema = z.object({
    /** Null only in a room with no still of the viewer's and no video. */
    hero: homeHeroSchema.nullable(),
    shelves: z.array(resolvedShelfSchema),
    /** Whether this is the inherited default rather than a layout the user arranged. */
    isDefault: z.boolean(),
});
export type HomeResponse = z.infer<typeof homeResponseSchema>;
