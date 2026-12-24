import type { DescribedKind, DomainKind } from "@private-stock/core";

import { db } from "../db.js";
import { keywordCarriersSql, keywordItemsSql, keywordReachSql, type TagViewer } from "./tagRepo.js";

/**
 * Which performers and sources go with which keywords, on them and on their items (§6 "Keywords,
 * on them and on their videos").
 *
 * Apart from `tagKeywordRepo`, which keeps the keywords put on somebody: everything here also
 * walks the keywords' items, always from the keyword's end (`keywordItemsSql`).
 */

const params = (viewer: TagViewer): { viewer: string; rootIds: string } => ({
    viewer: viewer.userId,
    rootIds: JSON.stringify(viewer.rootIds),
});

/** Every keyword of a room the viewer can see. */
const ROOM_KEYWORDS = `(SELECT "id" FROM "Tag"
                         WHERE "domain" = :domain AND "kind" = 'tag'
                           AND ("ownerId" IS NULL OR "ownerId" = :viewer))`;

/** How many performers and sources have each of these keywords; one nobody has has no entry. */
export const reachOf = (
    keywordIds: string[],
    viewer: TagViewer
): Map<string, { performer: number; source: number }> => {
    const rows = db
        .prepare(keywordReachSql(`(SELECT value FROM json_each(:ids))`))
        .all({ ids: JSON.stringify(keywordIds), ...params(viewer) }) as {
        keywordId: string;
        performer: number;
        source: number;
    }[];

    return new Map(
        rows.map(({ keywordId, performer, source }) => [keywordId, { performer, source }])
    );
};

export interface ReachableKeywordRow {
    tagId: string;
    name: string;
    private: 1 | null;
    anywhere: number;
    them: number;
    videos: number;
}

/** Every keyword some performer, or source, of a room has either way: the widest first. */
export const reachable = (
    domain: DomainKind,
    kind: DescribedKind,
    viewer: TagViewer
): ReachableKeywordRow[] =>
    db
        .prepare(
            `SELECT kw."id" AS "tagId", kw."name", iif(kw."ownerId" IS NULL, NULL, 1) AS "private",
                    count(*) AS "anywhere", sum("them") AS "them", sum("videos") AS "videos"
               FROM (SELECT "tagId", "keywordId", max("them") AS "them", max("videos") AS "videos"
                       FROM (SELECT "tagId", "keywordId", "kind", 1 AS "them", 0 AS "videos"
                               FROM (${keywordCarriersSql(ROOM_KEYWORDS)})
                             UNION ALL
                             SELECT "tagId", "keywordId", "kind", 0, 1
                               FROM (${keywordItemsSql(ROOM_KEYWORDS)}))
                      WHERE "kind" = :kind
                      GROUP BY "tagId", "keywordId") pair
               JOIN "Tag" kw ON kw."id" = pair."keywordId"
              GROUP BY kw."id"
              ORDER BY "anywhere" DESC, kw."name" COLLATE NOCASE, kw."id"`
        )
        .all({ domain, kind, ...params(viewer) }) as ReachableKeywordRow[];

export interface RowKeywordRow {
    /** The performer or source. */
    carrierId: string;
    tagId: string;
    name: string;
    onThem: 0 | 1;
    items: number;
}

/**
 * What a page of performers or sources is like: each one's own keywords, then the `perTag` most on
 * their items that are not already their own.
 */
export const keywordsOf = (
    domain: DomainKind,
    tagIds: string[],
    perTag: number,
    viewer: TagViewer
): RowKeywordRow[] =>
    db
        .prepare(
            `WITH pairs AS (
                 SELECT "tagId", "keywordId", max("them") AS "onThem", max("n") AS "items"
                   FROM (SELECT "tagId", "keywordId", 1 AS "them", 0 AS "n"
                           FROM (${keywordCarriersSql(ROOM_KEYWORDS)})
                          WHERE "tagId" IN (SELECT value FROM json_each(:ids))
                         UNION ALL
                         SELECT "tagId", "keywordId", 0, "n"
                           FROM (${keywordItemsSql(
                               ROOM_KEYWORDS,
                               `other."tagId" IN (SELECT value FROM json_each(:ids))`
                           )}))
                  GROUP BY "tagId", "keywordId"
             )
             SELECT "carrierId", "tagId", "name", "onThem", "items" FROM (
                 SELECT p."tagId" AS "carrierId", kw."id" AS "tagId", kw."name", p."onThem",
                        p."items",
                        row_number() OVER (
                            PARTITION BY p."tagId", p."onThem"
                            ORDER BY p."items" DESC, kw."name" COLLATE NOCASE, kw."id"
                        ) AS "place"
                   FROM pairs p JOIN "Tag" kw ON kw."id" = p."keywordId"
             )
             WHERE "onThem" = 1 OR "place" <= :perTag
             ORDER BY "carrierId", "onThem" DESC, "place"`
        )
        .all({
            domain,
            ids: JSON.stringify(tagIds),
            perTag,
            ...params(viewer),
        }) as RowKeywordRow[];
