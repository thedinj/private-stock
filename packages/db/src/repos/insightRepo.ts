import {
    INSIGHT_HOT_DAYS,
    type InsightItemListKind,
    type InsightKeywordStat,
    type InsightPairStat,
    type InsightTagStat,
} from "@private-stock/core";

import { db } from "../db.js";
import { SAVED_AT_MS, firstPerformerFinding, namedOnlySql } from "./itemFacts.js";
import { MEDIA_VISIBLE, type TagViewer, VISIBLE_TO_VIEWER } from "./tagRepo.js";
import { WATCHED } from "./userMediaRepo.js";

/**
 * Insights (§14i): the aggregates behind one person's snapshot of one room, the snapshot itself,
 * and the entries they put away.
 *
 * The aggregates are read only by the worker's `insights` job, while nobody is using the site:
 * each crosses every item the person can see. The web reads the snapshot row and the
 * dismissals, both primary-key lookups.
 *
 * Every count uses the grid's own population (`tagRepo.VISIBLE_TO_VIEWER`: listable, in the
 * room's libraries the person can reach, not hidden by them), so a figure on the page and the
 * Library set it opens agree.
 */

/** Who the snapshot is for: the person and the room's libraries they can reach. */
type InsightViewer = TagViewer;

const viewerParams = (viewer: InsightViewer): { viewer: string; rootIds: string } => ({
    viewer: viewer.userId,
    rootIds: JSON.stringify(viewer.rootIds),
});

// --- Aggregates (worker only) ----------------------------------------------------------------

/**
 * One facet's tags with this person's figures for each: items, ratings, unwatched, last view.
 *
 * Performers only (§14i), and library tags only: a performer is never private. A
 * tag on nothing they can see is left out. Every figure is of the tag's videos (§14i: taste and
 * viewing count videos); a tag on photos alone is kept, with no videos, so a favourite of that
 * kind is still in short supply.
 */
export type TagStatRow = Omit<InsightTagStat, "mentions">;

/** A video-only sum that is 0 rather than NULL when nothing matched. */
const videoSum = (expression: string): string =>
    `coalesce(sum(CASE WHEN m."kind" = 'video' THEN ${expression} END), 0)`;

const HOT_SINCE = `datetime('now', '-' || :hotDays || ' days')`;

/**
 * The person's own work per item, all time and in the last `INSIGHT_HOT_DAYS`: clips, captures,
 * and entries in their playlists and reels (a reel holds clips, so it counts the clip's item).
 *
 * Gathered once per item and joined, rather than looked up per tag per item: an item carrying
 * three performers would otherwise be searched three times. The tables are one person's, which
 * is small, and every source is reached by an index on the owner.
 */
const OWN_WORK = `
    "work" AS (
        SELECT "mediaId",
               sum("clip") AS "clips", sum("clip" * "recent") AS "recentClips",
               sum("capture") AS "captures", sum("capture" * "recent") AS "recentCaptures",
               sum("listed") AS "listed", sum("listed" * "recent") AS "recentListed"
          FROM (
            SELECT c."mediaId", 1 AS "clip", 0 AS "capture", 0 AS "listed",
                   c."createdAt" >= ${HOT_SINCE} AS "recent"
              FROM "Clip" c WHERE c."userId" = :viewer
            UNION ALL
            SELECT a."mediaId", 0, 1, 0, a."generatedAt" >= ${HOT_SINCE}
              FROM "Artifact" a INDEXED BY "idx_Artifact_capture_owner"
             WHERE a."createdByUserId" = :viewer AND a."kind" = 'capture'
            UNION ALL
            SELECT pi."mediaId", 0, 0, 1, pi."addedAt" >= ${HOT_SINCE}
              FROM "Playlist" p JOIN "PlaylistItem" pi ON pi."playlistId" = p."id"
             WHERE p."ownerId" = :viewer
            UNION ALL
            SELECT c."mediaId", 0, 0, 1, ri."addedAt" >= ${HOT_SINCE}
              FROM "Reel" r JOIN "ReelItem" ri ON ri."reelId" = r."id"
              JOIN "Clip" c ON c."id" = ri."clipId"
             WHERE r."ownerId" = :viewer
          )
         GROUP BY "mediaId"
    )`;

export const tagStats = (viewer: InsightViewer, domain: string): TagStatRow[] => {
    if (viewer.rootIds.length === 0) return [];

    const rows = db
        .prepare(
            `WITH ${OWN_WORK}
             SELECT t."id" AS "tagId", t."name", ut."favorite" IS NOT NULL AS "favorite",
                    sum(m."kind" = 'video') AS "videos",
                    sum(m."kind" = 'video' AND um."rating" IS NOT NULL) AS "rated",
                    coalesce(sum(CASE WHEN m."kind" = 'video' THEN um."rating" END), 0)
                        AS "ratingSum",
                    ${videoSum(`um."rating" <= 2`)} AS "ratedLow",
                    ${videoSum(`um."rating" = 1`)} AS "rated1",
                    ${videoSum(`um."rating" = 2`)} AS "rated2",
                    ${videoSum(`um."rating" = 3`)} AS "rated3",
                    sum(m."kind" = 'video' AND NOT ${WATCHED}) AS "unwatched",
                    ${videoSum(`um."rating" = 5`)} AS "rated5",
                    ${videoSum(`um."rating" = 4`)} AS "rated4",
                    ${videoSum(`um."favorite" IS NOT NULL`)} AS "hearted",
                    ${videoSum(`w."clips"`)} AS "clips",
                    ${videoSum(`w."captures"`)} AS "captures",
                    ${videoSum(`w."listed"`)} AS "listed",
                    ${videoSum(`um."lastViewedAt" >= ${HOT_SINCE}`)} AS "recentWatched",
                    ${videoSum(`w."recentClips"`)} AS "recentClips",
                    ${videoSum(`w."recentCaptures"`)} AS "recentCaptures",
                    ${videoSum(`w."recentListed"`)} AS "recentListed",
                    ${videoSum(`um."rating" >= 4 AND um."ratedAt" >= ${HOT_SINCE}`)}
                        AS "recentRatedHigh",
                    ${videoSum(`um."favoritedAt" >= ${HOT_SINCE}`)} AS "recentHearted",
                    max(CASE WHEN m."kind" = 'video' THEN um."lastViewedAt" END) AS "lastViewedAt"
               FROM "Tag" t
               JOIN "MediaTag" mt ON mt."tagId" = t."id" AND mt."userId" IS NULL
               JOIN ${MEDIA_VISIBLE} ON m."id" = mt."mediaId" AND ${VISIBLE_TO_VIEWER}
               LEFT JOIN "UserMedia" um ON um."userId" = :viewer AND um."mediaId" = m."id"
               LEFT JOIN "work" w ON w."mediaId" = m."id"
               LEFT JOIN "UserTag" ut ON ut."tagId" = t."id" AND ut."userId" = :viewer
                    AND ut."favorite" IS NOT NULL
              WHERE t."domain" = :domain AND t."kind" = 'performer' AND t."ownerId" IS NULL
              GROUP BY t."id"`
        )
        .all({ ...viewerParams(viewer), domain, hotDays: INSIGHT_HOT_DAYS }) as (Omit<
        TagStatRow,
        "favorite"
    > & {
        favorite: number;
    })[];

    return rows.map((row) => ({ ...row, favorite: row.favorite === 1 }));
};

/** The thresholds the item counts and lists are asked with (`@private-stock/core` insights). */
export interface InsightThresholds {
    watchedOften: number;
    neverOpenedDays: number;
    lovedUnseenDays: number;
}

/** Saved longer ago than `:neverOpenedDays`, by its file's date. */
const SAVED_BEFORE_NEVER_OPENED = `${SAVED_AT_MS}
    < (unixepoch('now') - :neverOpenedDays * 86400) * 1000`;

/** Rated 4 stars or more and not seen for a while -- or never, for an item rated unseen. */
const LOVED_UNSEEN = `(um."rating" >= 4
    AND coalesce(um."lastViewedAt", '') < datetime('now', '-' || :lovedUnseenDays || ' days'))`;

/** A keyword on the item, the library's or the viewer's own. */
const HAS_KEYWORD = `EXISTS (SELECT 1 FROM "MediaTag" kmt
                      JOIN "Tag" kt ON kt."id" = kmt."tagId" AND kt."kind" = 'tag'
                     WHERE kmt."mediaId" = m."id"
                       AND (kmt."userId" IS NULL OR kmt."userId" = :viewer))`;

/** One group of the inventory pass: items alike in kind, library, codec, shape and size. */
export interface InventoryGroupRow {
    kind: string;
    rootId: string;
    codec: string | null;
    orientation: string | null;
    resolution: string;
    items: number;
    durationMs: number;
    bytes: number;
    rating1: number;
    rating2: number;
    rating3: number;
    rating4: number;
    rating5: number;
    watched: number;
    withPerformer: number;
    withKeyword: number;
    /** Of the videos with a keyword, rated 1★ to 5★: what keywords are measured against. */
    keywordRating1: number;
    keywordRating2: number;
    keywordRating3: number;
    keywordRating4: number;
    keywordRating5: number;
    namedOnly: number;
    hearted: number;
    clipped: number;
    watchedOftenUnrated: number;
    neverOpened: number;
    lovedUnseen: number;
    unwatched: number;
    unwatchedBytes: number;
    cullItems: number;
    cullBytes: number;
    midBytes: number;
    highBytes: number;
    unratedBytes: number;
}

/**
 * Everything the inventory and the backlog count, in one pass over the person's items.
 *
 * Grouped finely enough that every breakdown is a sum over the rows -- a few hundred at most --
 * so the room's items are read once rather than once per figure.
 */
export const inventoryGroups = (
    viewer: InsightViewer,
    options: InsightThresholds
): InventoryGroupRow[] => {
    if (viewer.rootIds.length === 0) return [];

    return db
        .prepare(
            `SELECT m."kind", m."listRootId" AS "rootId", m."codec", m."orientation",
                    CASE WHEN m."width" IS NULL OR m."height" IS NULL THEN 'unknown'
                         WHEN min(m."width", m."height") >= 2160 THEN '2160'
                         WHEN min(m."width", m."height") >= 1440 THEN '1440'
                         WHEN min(m."width", m."height") >= 1080 THEN '1080'
                         WHEN min(m."width", m."height") >= 720 THEN '720'
                         ELSE 'sd' END AS "resolution",
                    count(*) AS "items",
                    coalesce(sum(m."durationMs"), 0) AS "durationMs",
                    coalesce(sum(m."listSize"), 0) AS "bytes",
                    coalesce(sum(um."rating" = 1), 0) AS "rating1",
                    coalesce(sum(um."rating" = 2), 0) AS "rating2",
                    coalesce(sum(um."rating" = 3), 0) AS "rating3",
                    coalesce(sum(um."rating" = 4), 0) AS "rating4",
                    coalesce(sum(um."rating" = 5), 0) AS "rating5",
                    coalesce(sum(${WATCHED}), 0) AS "watched",
                    sum(EXISTS (SELECT 1 FROM "MediaTag" pmt
                                  JOIN "Tag" pt ON pt."id" = pmt."tagId" AND pt."kind" = 'performer'
                                 WHERE pmt."mediaId" = m."id"
                                   AND (pmt."userId" IS NULL OR pmt."userId" = :viewer)))
                        AS "withPerformer",
                    sum(${HAS_KEYWORD}) AS "withKeyword",
                    coalesce(sum(um."rating" = 1 AND ${HAS_KEYWORD}), 0) AS "keywordRating1",
                    coalesce(sum(um."rating" = 2 AND ${HAS_KEYWORD}), 0) AS "keywordRating2",
                    coalesce(sum(um."rating" = 3 AND ${HAS_KEYWORD}), 0) AS "keywordRating3",
                    coalesce(sum(um."rating" = 4 AND ${HAS_KEYWORD}), 0) AS "keywordRating4",
                    coalesce(sum(um."rating" = 5 AND ${HAS_KEYWORD}), 0) AS "keywordRating5",
                    sum(${namedOnlySql("viewer")}) AS "namedOnly",
                    coalesce(sum(um."favorite" IS NOT NULL), 0) AS "hearted",
                    sum(EXISTS (SELECT 1 FROM "Clip" c
                                 WHERE c."mediaId" = m."id" AND c."userId" = :viewer))
                        AS "clipped",
                    coalesce(sum(um."viewCount" >= :watchedOften AND um."rating" IS NULL), 0)
                        AS "watchedOftenUnrated",
                    sum(NOT ${WATCHED} AND ${SAVED_BEFORE_NEVER_OPENED}) AS "neverOpened",
                    coalesce(sum(${LOVED_UNSEEN}), 0) AS "lovedUnseen",
                    sum(NOT ${WATCHED}) AS "unwatched",
                    coalesce(sum(CASE WHEN NOT ${WATCHED} THEN m."listSize" END), 0)
                        AS "unwatchedBytes",
                    coalesce(sum(um."rating" <= 2), 0) AS "cullItems",
                    coalesce(sum(CASE WHEN um."rating" <= 2 THEN m."listSize" END), 0)
                        AS "cullBytes",
                    coalesce(sum(CASE WHEN um."rating" = 3 THEN m."listSize" END), 0)
                        AS "midBytes",
                    coalesce(sum(CASE WHEN um."rating" >= 4 THEN m."listSize" END), 0)
                        AS "highBytes",
                    coalesce(sum(CASE WHEN um."rating" IS NULL THEN m."listSize" END), 0)
                        AS "unratedBytes"
               FROM ${MEDIA_VISIBLE}
               LEFT JOIN "UserMedia" um ON um."userId" = :viewer AND um."mediaId" = m."id"
              WHERE ${VISIBLE_TO_VIEWER}
              GROUP BY 1, 2, 3, 4, 5`
        )
        .all({ ...viewerParams(viewer), ...options }) as InventoryGroupRow[];
};

/** Each item list's condition and order, over `m` and the person's optional `um` row. */
const ITEM_LISTS: Record<InsightItemListKind, { where: string; key: string; order: string }> = {
    watchedOftenUnrated: {
        where: `um."viewCount" >= :watchedOften AND um."rating" IS NULL`,
        key: `um."viewCount"`,
        order: "DESC",
    },
    neverOpened: {
        where: `NOT ${WATCHED} AND ${SAVED_BEFORE_NEVER_OPENED}`,
        key: SAVED_AT_MS,
        order: "ASC",
    },
    largestUnwatched: { where: `NOT ${WATCHED}`, key: `m."listSize"`, order: "DESC" },
    lovedUnseen: { where: LOVED_UNSEEN, key: `coalesce(um."lastViewedAt", '')`, order: "ASC" },
};

/** The first few videos of one list, with the value they are ordered by. */
export const topItems = (
    viewer: InsightViewer,
    list: InsightItemListKind,
    thresholds: InsightThresholds,
    limit: number
): { mediaId: string; key: number | string }[] => {
    if (viewer.rootIds.length === 0) return [];

    const { where, key, order } = ITEM_LISTS[list];

    return db
        .prepare(
            `SELECT m."id" AS "mediaId", ${key} AS "key"
               FROM ${MEDIA_VISIBLE}
               LEFT JOIN "UserMedia" um ON um."userId" = :viewer AND um."mediaId" = m."id"
              WHERE ${VISIBLE_TO_VIEWER} AND m."kind" = 'video' AND ${where}
              ORDER BY 2 ${order}, m."id"
              LIMIT :limit`
        )
        .all({ ...viewerParams(viewer), ...thresholds, limit }) as {
        mediaId: string;
        key: number | string;
    }[];
};

/**
 * Every pair of performers on the same videos, with this person's ratings of those videos.
 * Library tags only, as `tagStats`; each pair once, the smaller id first.
 */
export const pairStats = (viewer: InsightViewer, domain: string): InsightPairStat[] => {
    if (viewer.rootIds.length === 0) return [];

    return db
        .prepare(
            `SELECT ta."tagId" AS "a", tb."tagId" AS "b", count(*) AS "videos",
                    count(um."rating") AS "rated", coalesce(sum(um."rating"), 0) AS "ratingSum",
                    coalesce(sum(um."rating" >= 3), 0) AS "kept",
                    coalesce(sum(um."rating" >= 4), 0) AS "high"
               FROM ${MEDIA_VISIBLE}
               JOIN "MediaTag" ta ON ta."mediaId" = m."id" AND ta."userId" IS NULL
               JOIN "Tag" t1 ON t1."id" = ta."tagId" AND t1."kind" = 'performer'
                    AND t1."domain" = :domain
               JOIN "MediaTag" tb ON tb."mediaId" = m."id" AND tb."userId" IS NULL
                    AND tb."tagId" > ta."tagId"
               JOIN "Tag" t2 ON t2."id" = tb."tagId" AND t2."kind" = 'performer'
                    AND t2."domain" = :domain
               LEFT JOIN "UserMedia" um ON um."userId" = :viewer AND um."mediaId" = m."id"
              WHERE ${VISIBLE_TO_VIEWER} AND m."kind" = 'video'
              GROUP BY ta."tagId", tb."tagId"`
        )
        .all({ ...viewerParams(viewer), domain }) as InsightPairStat[];
};

/**
 * Every keyword on the person's videos, with their ratings of those videos.
 *
 * Unlike a performer, a keyword may be private, so the person's own count with the library's:
 * a private tag's assignments are theirs (`MediaTag.userId` matches the tag's owner).
 */
export const keywordStats = (viewer: InsightViewer, domain: string): InsightKeywordStat[] => {
    if (viewer.rootIds.length === 0) return [];

    return db
        .prepare(
            `SELECT t."id" AS "tagId", t."name", count(*) AS "videos",
                    count(um."rating") AS "rated", coalesce(sum(um."rating"), 0) AS "ratingSum"
               FROM "Tag" t
               JOIN "MediaTag" mt ON mt."tagId" = t."id"
                    AND (mt."userId" IS NULL OR mt."userId" = :viewer)
               JOIN ${MEDIA_VISIBLE} ON m."id" = mt."mediaId" AND ${VISIBLE_TO_VIEWER}
               LEFT JOIN "UserMedia" um ON um."userId" = :viewer AND um."mediaId" = m."id"
              WHERE t."domain" = :domain AND t."kind" = 'tag'
                AND (t."ownerId" IS NULL OR t."ownerId" = :viewer)
                AND m."kind" = 'video'
              GROUP BY t."id"`
        )
        .all({ ...viewerParams(viewer), domain }) as InsightKeywordStat[];
};

/** Items per calendar month their file was saved (`SAVED_AT_MS`), oldest first. */
export const savedByMonth = (viewer: InsightViewer): { key: string; count: number }[] => {
    if (viewer.rootIds.length === 0) return [];

    return db
        .prepare(
            `SELECT "key", count(*) AS "count"
               FROM (SELECT strftime('%Y-%m', ${SAVED_AT_MS} / 1000, 'unixepoch') AS "key"
                       FROM ${MEDIA_VISIBLE}
                      WHERE ${VISIBLE_TO_VIEWER})
              WHERE "key" IS NOT NULL
              GROUP BY 1 ORDER BY 1`
        )
        .all(viewerParams(viewer)) as { key: string; count: number }[];
};

/**
 * Videos per day their file was saved (`SAVED_AT_MS`, as a UTC day), oldest first: the calendar.
 * Videos only, as every set Insights opens (§14i).
 */
export const savedByDay = (viewer: InsightViewer): { key: string; count: number }[] => {
    if (viewer.rootIds.length === 0) return [];

    return db
        .prepare(
            `SELECT "key", count(*) AS "count"
               FROM (SELECT strftime('%Y-%m-%d', ${SAVED_AT_MS} / 1000, 'unixepoch') AS "key"
                       FROM ${MEDIA_VISIBLE}
                      WHERE ${VISIBLE_TO_VIEWER} AND m."kind" = 'video')
              WHERE "key" IS NOT NULL
              GROUP BY 1 ORDER BY 1`
        )
        .all(viewerParams(viewer)) as { key: string; count: number }[];
};

/**
 * Videos with a performer, by how their name was found (`firstPerformerFinding`): the rest of
 * "Where names come from", with a confirmed suggestion kept apart (`faceConfirmed`,
 * `onScreenConfirmed`). `namedOnly` is counted with the inventory, per library.
 */
export const nameOrigins = (viewer: InsightViewer): { key: string; count: number }[] => {
    if (viewer.rootIds.length === 0) return [];

    return db
        .prepare(
            `SELECT "key", count(*) AS "count"
               FROM (SELECT ${firstPerformerFinding("viewer")} AS "key"
                       FROM ${MEDIA_VISIBLE}
                      WHERE ${VISIBLE_TO_VIEWER} AND m."kind" = 'video')
              WHERE "key" IS NOT NULL
              GROUP BY 1`
        )
        .all(viewerParams(viewer)) as { key: string; count: number }[];
};

/** Items per year their own metadata says they were recorded, oldest first; undated left out. */
export const recordedByYear = (viewer: InsightViewer): { key: string; count: number }[] => {
    if (viewer.rootIds.length === 0) return [];

    return db
        .prepare(
            `SELECT strftime('%Y', m."capturedAt") AS "key", count(*) AS "count"
               FROM ${MEDIA_VISIBLE}
              WHERE ${VISIBLE_TO_VIEWER} AND m."capturedAt" IS NOT NULL
              GROUP BY 1 HAVING "key" IS NOT NULL ORDER BY 1`
        )
        .all(viewerParams(viewer)) as { key: string; count: number }[];
};

/** The person's own clips and captures of items in the room they can see. */
export const ownWork = (viewer: InsightViewer): { clips: number; captures: number } => {
    if (viewer.rootIds.length === 0) return { clips: 0, captures: 0 };

    const params = viewerParams(viewer);
    const clips = db
        .prepare(
            `SELECT count(*) FROM "Clip" c
               JOIN ${MEDIA_VISIBLE} ON m."id" = c."mediaId" AND ${VISIBLE_TO_VIEWER}
              WHERE c."userId" = :viewer`
        )
        .pluck()
        .get(params) as number;
    const captures = db
        .prepare(
            `SELECT count(*) FROM "Artifact" a INDEXED BY "idx_Artifact_capture_owner"
               JOIN ${MEDIA_VISIBLE} ON m."id" = a."mediaId" AND ${VISIBLE_TO_VIEWER}
              WHERE a."createdByUserId" = :viewer AND a."kind" = 'capture'`
        )
        .pluck()
        .get(params) as number;

    return { clips, captures };
};

/** A tag's untagged mentions, with what a list needs of a tag no visible item carries. */
export interface MentionRow {
    name: string;
    favorite: boolean;
    n: number;
}

/**
 * For each performer, the videos whose own text names them and which do not carry them --
 * what the Library's `?mentions=<id>&notTags=<id>` opens on its Videos tab (§5b "Find
 * untagged"), refusals left out as that filter leaves them out.
 */
export const untaggedMentions = (
    viewer: InsightViewer,
    domain: string
): Map<string, MentionRow> => {
    if (viewer.rootIds.length === 0) return new Map();

    const rows = db
        .prepare(
            `SELECT mm."tagId", t."name",
                    EXISTS (SELECT 1 FROM "UserTag" ut
                             WHERE ut."userId" = :viewer AND ut."tagId" = t."id"
                               AND ut."favorite" IS NOT NULL) AS "favorite",
                    count(DISTINCT mm."mediaId") AS "n"
               FROM "Tag" t
               JOIN "MediaMention" mm ON mm."tagId" = t."id"
               JOIN ${MEDIA_VISIBLE} ON m."id" = mm."mediaId" AND ${VISIBLE_TO_VIEWER}
              WHERE t."domain" = :domain AND t."kind" = 'performer' AND t."ownerId" IS NULL
                AND m."kind" = 'video'
                AND NOT EXISTS (SELECT 1 FROM "ItemRefusal" r
                                 WHERE r."tagId" = mm."tagId" AND r."mediaId" = mm."mediaId")
                AND NOT EXISTS (SELECT 1 FROM "MediaTag" mt
                                 WHERE mt."mediaId" = mm."mediaId" AND mt."tagId" = mm."tagId")
              GROUP BY mm."tagId"`
        )
        .all({ ...viewerParams(viewer), domain }) as (Omit<MentionRow, "favorite"> & {
        tagId: string;
        favorite: number;
    })[];

    return new Map(
        rows.map((row) => [row.tagId, { name: row.name, favorite: row.favorite === 1, n: row.n }])
    );
};

// --- Snapshots -------------------------------------------------------------------------------

export interface InsightSnapshotRow {
    payloadJson: string;
    computedAt: string;
}

export const findSnapshot = (userId: string, domain: string): InsightSnapshotRow | undefined =>
    db
        .prepare(
            `SELECT "payloadJson", "computedAt" FROM "InsightSnapshot"
              WHERE "userId" = ? AND "domain" = ?`
        )
        .get(userId, domain) as InsightSnapshotRow | undefined;

export const saveSnapshot = (userId: string, domain: string, payloadJson: string): void => {
    db.prepare(
        `INSERT INTO "InsightSnapshot" ("userId", "domain", "payloadJson", "computedAt")
         VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT ("userId", "domain") DO UPDATE
            SET "payloadJson" = excluded."payloadJson", "computedAt" = excluded."computedAt"`
    ).run(userId, domain, payloadJson);
};

/** A room the person can no longer reach keeps no snapshot of it. */
export const dropSnapshotsExcept = (userId: string, domains: string[]): number =>
    db
        .prepare(
            `DELETE FROM "InsightSnapshot"
              WHERE "userId" = ? AND "domain" NOT IN (SELECT value FROM json_each(?))`
        )
        .run(userId, JSON.stringify(domains)).changes;

// --- Dismissals ------------------------------------------------------------------------------

/** Every entry this person put away, as `list:tagId`. */
export const dismissedKeys = (userId: string): Set<string> =>
    new Set(
        db
            .prepare(`SELECT "list" || ':' || "tagId" FROM "InsightDismissal" WHERE "userId" = ?`)
            .pluck()
            .all(userId) as string[]
    );

export interface DismissalRow {
    list: string;
    tagId: string;
    name: string;
    ownerId: string | null;
    domain: string;
}

/**
 * Every entry this person put away, with the tag's name and where it lives, newest first: what
 * the page lists for bringing back. The caller decides which tags this room may show.
 */
export const dismissals = (userId: string): DismissalRow[] =>
    db
        .prepare(
            `SELECT d."list", d."tagId", t."name", t."ownerId", t."domain"
               FROM "InsightDismissal" d
               JOIN "Tag" t ON t."id" = d."tagId"
              WHERE d."userId" = ?
              ORDER BY d."createdAt" DESC, t."name"`
        )
        .all(userId) as DismissalRow[];

export const dismiss = (userId: string, list: string, tagId: string): void => {
    db.prepare(
        `INSERT OR IGNORE INTO "InsightDismissal" ("userId", "list", "tagId") VALUES (?, ?, ?)`
    ).run(userId, list, tagId);
};

export const undismiss = (userId: string, list: string, tagId: string): void => {
    db.prepare(
        `DELETE FROM "InsightDismissal" WHERE "userId" = ? AND "list" = ? AND "tagId" = ?`
    ).run(userId, list, tagId);
};
