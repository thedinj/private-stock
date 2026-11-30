import type { InsightTagKind, InsightTagStat } from "@private-stock/core";

import { db } from "../db.js";
import { MEDIA_VISIBLE, type TagViewer, VISIBLE_TO_VIEWER } from "./tagRepo.js";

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
 * Library tags only: performers and sources are never private (`tagRepo.assertPrivatable`). A
 * tag on nothing they can see is left out.
 */
export const tagStats = (
    viewer: InsightViewer,
    domain: string,
    kind: InsightTagKind
): InsightTagStat[] => {
    if (viewer.rootIds.length === 0) return [];

    const rows = db
        .prepare(
            `SELECT t."id" AS "tagId", t."name", ut."favorite" IS NOT NULL AS "favorite",
                    count(*) AS "items",
                    count(um."rating") AS "rated",
                    coalesce(sum(um."rating"), 0) AS "ratingSum",
                    sum(um."watchedAt" IS NULL) AS "unwatched",
                    max(um."lastViewedAt") AS "lastViewedAt"
               FROM "Tag" t
               JOIN "MediaTag" mt ON mt."tagId" = t."id" AND mt."userId" IS NULL
               JOIN ${MEDIA_VISIBLE} ON m."id" = mt."mediaId" AND ${VISIBLE_TO_VIEWER}
               LEFT JOIN "UserMedia" um ON um."userId" = :viewer AND um."mediaId" = m."id"
               LEFT JOIN "UserTag" ut ON ut."tagId" = t."id" AND ut."userId" = :viewer
                    AND ut."favorite" IS NOT NULL
              WHERE t."domain" = :domain AND t."kind" = :kind AND t."ownerId" IS NULL
              GROUP BY t."id"`
        )
        .all({ ...viewerParams(viewer), domain, kind }) as (Omit<InsightTagStat, "favorite"> & {
        favorite: number;
    })[];

    return rows.map((row) => ({ ...row, favorite: row.favorite === 1 }));
};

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
    watchedOftenUnrated: number;
    neverOpened: number;
    cullItems: number;
    cullBytes: number;
}

/**
 * Everything the inventory and the backlog count, in one pass over the person's items.
 *
 * Grouped finely enough that every breakdown is a sum over the rows -- a few hundred at most --
 * so the room's items are read once rather than once per figure.
 */
export const inventoryGroups = (
    viewer: InsightViewer,
    options: { watchedOften: number; neverOpenedDays: number }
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
                    coalesce(sum(um."watchedAt" IS NOT NULL), 0) AS "watched",
                    sum(EXISTS (SELECT 1 FROM "MediaTag" pmt
                                  JOIN "Tag" pt ON pt."id" = pmt."tagId" AND pt."kind" = 'performer'
                                 WHERE pmt."mediaId" = m."id"
                                   AND (pmt."userId" IS NULL OR pmt."userId" = :viewer)))
                        AS "withPerformer",
                    coalesce(sum(um."viewCount" >= :watchedOften AND um."rating" IS NULL), 0)
                        AS "watchedOftenUnrated",
                    sum(um."watchedAt" IS NULL
                        AND m."addedAt" < datetime('now', '-' || :neverOpenedDays || ' days'))
                        AS "neverOpened",
                    coalesce(sum(um."rating" <= 2), 0) AS "cullItems",
                    coalesce(sum(CASE WHEN um."rating" <= 2 THEN m."listSize" END), 0)
                        AS "cullBytes"
               FROM ${MEDIA_VISIBLE}
               LEFT JOIN "UserMedia" um ON um."userId" = :viewer AND um."mediaId" = m."id"
              WHERE ${VISIBLE_TO_VIEWER}
              GROUP BY 1, 2, 3, 4, 5`
        )
        .all({ ...viewerParams(viewer), ...options }) as InventoryGroupRow[];
};

/** Items added per calendar month, oldest first. */
export const addedByMonth = (viewer: InsightViewer): { key: string; count: number }[] => {
    if (viewer.rootIds.length === 0) return [];

    return db
        .prepare(
            `SELECT strftime('%Y-%m', m."addedAt") AS "key", count(*) AS "count"
               FROM ${MEDIA_VISIBLE}
              WHERE ${VISIBLE_TO_VIEWER} AND m."addedAt" IS NOT NULL
              GROUP BY 1 ORDER BY 1`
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

/**
 * For each tag, the items whose own text names it and which do not carry it -- what the
 * Library's `?mentions=<id>&notTags=<id>` opens (§5b "Find untagged"), refusals left out as
 * that filter leaves them out.
 */
export const untaggedMentions = (viewer: InsightViewer, tagIds: string[]): Map<string, number> => {
    if (viewer.rootIds.length === 0 || tagIds.length === 0) return new Map();

    const rows = db
        .prepare(
            `SELECT mm."tagId", count(DISTINCT mm."mediaId") AS "n"
               FROM "MediaMention" mm
               JOIN ${MEDIA_VISIBLE} ON m."id" = mm."mediaId" AND ${VISIBLE_TO_VIEWER}
              WHERE mm."tagId" IN (SELECT value FROM json_each(:tagIds))
                AND NOT EXISTS (SELECT 1 FROM "ItemRefusal" r
                                 WHERE r."tagId" = mm."tagId" AND r."mediaId" = mm."mediaId")
                AND NOT EXISTS (SELECT 1 FROM "MediaTag" mt
                                 WHERE mt."mediaId" = mm."mediaId" AND mt."tagId" = mm."tagId")
              GROUP BY mm."tagId"`
        )
        .all({ ...viewerParams(viewer), tagIds: JSON.stringify(tagIds) }) as {
        tagId: string;
        n: number;
    }[];

    return new Map(rows.map((row) => [row.tagId, row.n]));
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
