import {
    type InsightDismissal,
    type InsightDismissedRow,
    type InsightListKind,
    type InsightPair,
    type InsightPairRow,
    type InsightItemListKind,
    type InsightItemStrip,
    type InsightTagEntry,
    type InsightTagLists,
    type InsightTagRowLists,
    type InsightsResponse,
    NotFoundError,
    insightItemListKinds,
    insightListKinds,
    insightSnapshotSchema,
} from "@private-stock/core";
import { insightRepo, jobRepo, read, runNow, tagRepo, userTagRepo } from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import { listPage } from "./mediaService";
import { roomOf } from "./room";
import { picturesReads } from "./tagPictureService";
import { visibleTo } from "./tagService";

/**
 * Insights (§14i): one person's snapshot of the request's room, as they may see it.
 *
 * The snapshot is the worker's; this only reads it back, narrows it, and puts faces to it --
 * the tags' pictures and the item lists' first few tiles. One primary-key read and two short
 * lookups, never the aggregates (§20). Each person sees only their own: the figures are their
 * ratings and views, and the room's population as their libraries make it.
 *
 * What is narrowed here rather than in the worker:
 * - entries the person put away, which are listed apart for bringing back -- only those on a
 *   tag this room shows, and only on a list that still exists;
 * - the cull (rated 1-2, with its size), only for someone who may delete -- on the storage
 *   waffle too, where the 1-2★ bytes are folded into the 3★ for anyone else;
 * - the Review queue lines, only for an administrator -- the worker writes them only for one,
 *   and the check is repeated so a scope taken away takes effect before the next pass;
 * - hearts, read again for every entry and every performer the charts draw, so a heart pressed
 *   on the page shows at once rather than after the next pass;
 * - item tiles, read again, so an item hidden or deleted since the pass is not shown.
 */

/** Requested work's band: ahead of every sweep, as a pressed button is (§7c). */
const REFRESH_PRIORITY = 50;

/** Tiles per item strip. */
const STRIP = 5;

/** SQLite's UTC `YYYY-MM-DD HH:MM:SS`, as an ISO instant for the client. */
const isoOf = (sqlite: string): string => `${sqlite.replace(" ", "T")}Z`;

const narrowLists = (
    lists: InsightTagLists,
    dismissed: Set<string>,
    favorites: (tagId: string) => boolean,
    pictures: Map<string, { smallUrl: string }>
): InsightTagRowLists =>
    Object.fromEntries(
        insightListKinds.map((list) => [
            list,
            lists[list]
                .filter((entry) => !dismissed.has(`${list}:${entry.tagId}`))
                .map((entry: InsightTagEntry) => ({
                    ...entry,
                    favorite: favorites(entry.tagId),
                    pictureUrl: pictures.get(entry.tagId)?.smallUrl ?? null,
                })),
        ])
    ) as InsightTagRowLists;

export const getInsights = (auth: AuthContext): InsightsResponse => {
    const domain = roomOf(auth);
    const row = insightRepo.findSnapshot(auth.userId, domain);
    const refreshing = jobRepo.isLive("insights");

    if (!row) {
        return { computedAt: null, refreshing, insights: null };
    }

    // A snapshot from an older shape reads as none until the next pass replaces it.
    const parsed = insightSnapshotSchema.safeParse(JSON.parse(row.payloadJson));

    if (!parsed.success) {
        return { computedAt: null, refreshing, insights: null };
    }

    const snapshot = parsed.data;
    const dismissed = insightRepo.dismissedKeys(auth.userId);
    const kinds = new Set<string>(insightListKinds);
    const putAway = insightRepo
        .dismissals(auth.userId)
        .filter((row) => kinds.has(row.list) && visibleTo(row, auth));
    const lists = [snapshot.tags.performer];
    const tagIds = new Set([
        ...lists.flatMap((byList) =>
            insightListKinds.flatMap((list) => byList[list].map((entry) => entry.tagId))
        ),
        ...[...snapshot.pairs, ...snapshot.frequentPairs].flatMap((pair) => [
            pair.a.tagId,
            pair.b.tagId,
        ]),
        ...putAway.map((row) => row.tagId),
    ]);
    // Hearts only: the charts draw no pictures, so these are not asked for theirs.
    const chartTagIds = [
        ...snapshot.performerFigures.top.map((figure) => figure.tagId),
        ...snapshot.network.nodes.map((node) => node.tagId),
    ];
    const mediaIds = [
        ...new Set(insightItemListKinds.flatMap((list) => snapshot.items[list].mediaIds)),
    ];

    const { pictures, tiles } = runNow(
        (function* () {
            const pictures = yield* picturesReads([...tagIds], auth);
            const rows = yield* read("listByIds", mediaIds, auth.userId, auth.accessibleRootIds);
            const tiles = yield* listPage(rows, auth.userId);

            return { pictures, tiles: new Map(tiles.map((tile) => [tile.id, tile])) };
        })()
    );

    const favoriteIds = userTagRepo.favoritesAmong(auth.userId, [
        ...new Set([...tagIds, ...chartTagIds]),
    ]);
    const mayDelete = auth.scopes.includes("delete");
    const disk = snapshot.inventory.diskByRating;
    const favorites = (tagId: string): boolean => favoriteIds.has(tagId);
    const picture = (tagId: string): string | null => pictures.get(tagId)?.smallUrl ?? null;
    const pairRow = (pair: InsightPair): InsightPairRow => ({
        ...pair,
        a: { ...pair.a, pictureUrl: picture(pair.a.tagId), favorite: favorites(pair.a.tagId) },
        b: { ...pair.b, pictureUrl: picture(pair.b.tagId), favorite: favorites(pair.b.tagId) },
    });

    return {
        computedAt: isoOf(row.computedAt),
        refreshing,
        insights: {
            inventory: {
                ...snapshot.inventory,
                diskByRating: mayDelete
                    ? disk
                    : { ...disk, low: null, lowInPile: null, mid: disk.mid + disk.low },
            },
            performerFigures: {
                ...snapshot.performerFigures,
                top: snapshot.performerFigures.top.map((figure) => ({
                    ...figure,
                    favorite: favorites(figure.tagId),
                })),
            },
            network: {
                ...snapshot.network,
                nodes: snapshot.network.nodes.map((node) => ({
                    ...node,
                    favorite: favorites(node.tagId),
                })),
            },
            tags: {
                performer: narrowLists(snapshot.tags.performer, dismissed, favorites, pictures),
            },
            keywords: snapshot.keywords,
            pairs: snapshot.pairs.map(pairRow),
            frequentPairs: snapshot.frequentPairs.map(pairRow),
            items: Object.fromEntries(
                insightItemListKinds.map((list): [InsightItemListKind, InsightItemStrip] => {
                    const { count, bytes, mediaIds: ids } = snapshot.items[list];

                    return [
                        list,
                        {
                            count,
                            bytes,
                            items: ids.flatMap((id) => tiles.get(id) ?? []).slice(0, STRIP),
                        },
                    ];
                })
            ) as Record<InsightItemListKind, InsightItemStrip>,
            backlog: {
                ...snapshot.backlog,
                cull: mayDelete ? snapshot.backlog.cull : null,
            },
            review: auth.scopes.includes("admin") ? snapshot.review : null,
            dismissed: putAway.map((row): InsightDismissedRow => ({
                list: row.list as InsightListKind,
                tagId: row.tagId,
                name: row.name,
                pictureUrl: picture(row.tagId),
                favorite: favorites(row.tagId),
            })),
        },
    };
};

/** Work everybody's snapshots out again now, rather than when the site is next quiet. */
export const refreshInsights = (auth: AuthContext): { refreshing: true } => {
    roomOf(auth);
    jobRepo.requestKind("insights", auth.userId, REFRESH_PRIORITY);

    return { refreshing: true };
};

/** Put an entry away, or bring it back. Only on a tag the person can see in this room. */
export const setDismissed = (
    input: InsightDismissal,
    dismissed: boolean,
    auth: AuthContext
): { dismissed: boolean } => {
    const tag = tagRepo.findById(input.tagId);

    if (!tag || !visibleTo(tag, auth)) {
        throw new NotFoundError("Tag not found");
    }

    if (dismissed) {
        insightRepo.dismiss(auth.userId, input.list, input.tagId);
    } else {
        insightRepo.undismiss(auth.userId, input.list, input.tagId);
    }

    return { dismissed };
};
