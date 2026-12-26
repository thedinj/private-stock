import { db } from "../db.js";
import {
    MEDIA_VISIBLE,
    VISIBLE_TO_VIEWER,
    inVocabulary,
    viewerParams,
    vocabularyOwner,
    type TagViewer,
    type TagVocabulary,
} from "./tagRepo.js";

/**
 * What a tag page's prints are drawn from (§6 "A tag's prints"): the viewer's own picks among the
 * tag's items, its items at large, and where a performer's face is on them.
 *
 * Every list is of what the viewer may be shown (`VISIBLE_TO_VIEWER`) and in the seed's order, so a
 * day's prints hold still. Nothing here reads an item's row: the few that are printed are hydrated
 * afterwards.
 */

export interface Shuffle {
    a: number;
    b: number;
    prime: number;
}

export interface PrintPickRow {
    source: "still" | "clip" | "loved";
    /** The still's or the clip's id; the item's for a loved one. */
    id: string;
    mediaId: string;
    /** Where the still was taken or the clip starts; null for a loved item or a photograph. */
    atMs: number | null;
    /** 1 for a clip that carries the tag itself, which is surely of it. */
    tagged: 1 | null;
}

/**
 * The viewer's stills and clips of a tag's items, and those they hearted or gave 4★ or more: at
 * most `limit` of each.
 *
 * Always from the viewer's end. A person has hundreds of each, where one tag may be on thousands
 * of videos; each is then looked up in the tag's assignments, which `idx_MediaTag_tagId` covers.
 */
export const picks = (
    tagId: string,
    owner: TagVocabulary,
    viewer: TagViewer,
    shuffle: Shuffle,
    limit: number
): PrintPickRow[] => {
    const carries = (mediaId: string): string =>
        `EXISTS (SELECT 1 FROM "MediaTag" mt
                  WHERE mt."tagId" = :tagId AND mt."mediaId" = ${mediaId}
                    AND ${inVocabulary('mt."userId"', owner)})`;
    const leg = (columns: string, from: string, where: string, rowid: string): string =>
        `SELECT * FROM (
             SELECT ${columns}
               FROM ${from}
              WHERE ${where}
              ORDER BY (${rowid} * :a + :b) % :prime LIMIT :limit)`;
    const visible = (mediaId: string): string =>
        `CROSS JOIN ${MEDIA_VISIBLE} ON m."id" = ${mediaId} AND ${VISIBLE_TO_VIEWER}`;

    return db
        .prepare(
            [
                leg(
                    `'still' AS "source", a."id", a."mediaId", a."atMs", NULL AS "tagged"`,
                    `"Artifact" a ${visible('a."mediaId"')}`,
                    `a."kind" = 'capture' AND a."createdByUserId" = :viewer
                     AND ${carries('a."mediaId"')}`,
                    "a.rowid"
                ),
                leg(
                    `'clip', c."id", c."mediaId", c."startMs", own."tagged"`,
                    `"Clip" c ${visible('c."mediaId"')}
                      LEFT JOIN (SELECT DISTINCT "clipId", 1 AS "tagged" FROM "ClipTag"
                                  WHERE "tagId" = :tagId) own ON own."clipId" = c."id"`,
                    `c."userId" = :viewer
                     AND (own."tagged" = 1 OR ${carries('c."mediaId"')})`,
                    "c.rowid"
                ),
                leg(
                    `'loved', loved."mediaId", loved."mediaId", NULL, NULL`,
                    `(SELECT "mediaId" FROM "UserMedia"
                       WHERE "userId" = :viewer AND "favorite" IS NOT NULL
                      UNION
                      SELECT "mediaId" FROM "UserMedia"
                       WHERE "userId" = :viewer AND "rating" IN (4, 5)) loved
                     ${visible('loved."mediaId"')}`,
                    carries('loved."mediaId"'),
                    "m.rowid"
                ),
            ].join(" UNION ALL ")
        )
        .all({
            tagId,
            owner: vocabularyOwner(owner),
            ...viewerParams(viewer),
            ...shuffle,
            limit,
        }) as PrintPickRow[];
};

/** A tag's items in the seed's order, videos before photographs. */
export const others = (
    tagId: string,
    owner: TagVocabulary,
    viewer: TagViewer,
    shuffle: Shuffle,
    limit: number
): string[] =>
    db
        .prepare(
            `SELECT mt."mediaId"
               FROM "MediaTag" mt
              CROSS JOIN ${MEDIA_VISIBLE} ON m."id" = mt."mediaId" AND ${VISIBLE_TO_VIEWER}
              WHERE mt."tagId" = :tagId AND ${inVocabulary('mt."userId"', owner)}
              ORDER BY (m."kind" = 'video') DESC, (m.rowid * :a + :b) % :prime
              LIMIT :limit`
        )
        .pluck()
        .all({
            tagId,
            owner: vocabularyOwner(owner),
            ...viewerParams(viewer),
            ...shuffle,
            limit,
        }) as string[];

/** Items somebody confirmed this performer's face on, in the seed's order. */
export const facedItems = (
    tagId: string,
    viewer: TagViewer,
    shuffle: Shuffle,
    limit: number
): string[] =>
    db
        .prepare(
            `SELECT f."mediaId"
               FROM (SELECT DISTINCT "mediaId" FROM "Face" WHERE "tagId" = :tagId) f
              CROSS JOIN ${MEDIA_VISIBLE} ON m."id" = f."mediaId" AND ${VISIBLE_TO_VIEWER}
              ORDER BY (m.rowid * :a + :b) % :prime
              LIMIT :limit`
        )
        .pluck()
        .all({ tagId, ...viewerParams(viewer), ...shuffle, limit }) as string[];

export interface PrintFace {
    mediaId: string;
    /** The sprite tile's moment (§9 "What a tile shows"); null on a photograph. */
    atMs: number | null;
    x: number;
    y: number;
    w: number;
    h: number;
    score: number;
}

/** A performer's confirmed faces on these items, the largest and surest first. */
export const facesOn = (tagId: string, mediaIds: readonly string[]): PrintFace[] =>
    db
        .prepare(
            `SELECT "mediaId", "atMs", "x", "y", "w", "h", "score" FROM "Face"
              WHERE "tagId" = ? AND "mediaId" IN (SELECT value FROM json_each(?))
              ORDER BY "h" * "score" DESC, "id"`
        )
        .all(tagId, JSON.stringify(mediaIds)) as PrintFace[];

/** How many of the library's performers are tagged on each of these items; absent for none. */
export const performerCounts = (mediaIds: readonly string[]): Map<string, number> =>
    new Map(
        (
            db
                .prepare(
                    `SELECT mt."mediaId", count(*) AS "n"
                       FROM json_each(?) asked
                       JOIN "MediaTag" mt ON mt."mediaId" = asked.value AND mt."userId" IS NULL
                       JOIN "Tag" t ON t."id" = mt."tagId" AND t."kind" = 'performer'
                      GROUP BY mt."mediaId"`
                )
                .all(JSON.stringify(mediaIds)) as { mediaId: string; n: number }[]
        ).map((row) => [row.mediaId, row.n])
    );

export interface PrintCarrierRow {
    id: string;
    name: string;
    kind: "performer" | "source";
    ownerId: string | null;
    honored: 1 | null;
    favorite: 1 | null;
    /** 1 when the viewer has a still, a clip or a loved item of theirs. */
    picked: 1 | 0;
}

/**
 * The performers and sources a keyword is on that have anything to show this viewer -- an item, or
 * a picture of their own -- in the seed's order. The caller has checked they can see the keyword.
 *
 * All of them: how many there are decides whether the page shows them at all.
 * The viewer's picks are walked from their end, and `CROSS JOIN` holds the planner to it: left alone
 * it read every item of each performer again for each pick. In two legs because each owner's
 * assignments have an index of their own by item.
 */
export const carriers = (
    keywordId: string,
    viewer: TagViewer,
    shuffle: Shuffle
): PrintCarrierRow[] => {
    const pickedLeg = (assignments: string): string =>
        `SELECT mt."tagId"
           FROM "theirs"
          CROSS JOIN "MediaTag" mt ON mt."mediaId" = "theirs"."mediaId" AND ${assignments}
          CROSS JOIN "TagKeyword" tk
             ON tk."tagId" = mt."tagId" AND tk."keywordId" = :keywordId`;

    return db
        .prepare(
            `WITH "theirs" AS MATERIALIZED (
                 SELECT "mediaId" FROM "Artifact"
                  WHERE "kind" = 'capture' AND "createdByUserId" = :viewer
                 UNION
                 SELECT "mediaId" FROM "Clip" WHERE "userId" = :viewer
                 UNION
                 SELECT "mediaId" FROM "UserMedia"
                  WHERE "userId" = :viewer AND "favorite" IS NOT NULL
                 UNION
                 SELECT "mediaId" FROM "UserMedia"
                  WHERE "userId" = :viewer AND "rating" IN (4, 5)
             ), "pickedOf" AS MATERIALIZED (
                 ${pickedLeg('mt."userId" IS NULL')}
                 UNION
                 ${pickedLeg('mt."userId" = :viewer')}
             )
             SELECT t."id", t."name", t."kind", t."ownerId", ut."honored", ut."favorite",
                    t."id" IN (SELECT "tagId" FROM "pickedOf") AS "picked"
               FROM "TagKeyword" tk
               JOIN "Tag" t ON t."id" = tk."tagId"
                AND (t."ownerId" IS NULL OR t."ownerId" = :viewer)
               LEFT JOIN "UserTag" ut ON ut."userId" = :viewer AND ut."tagId" = t."id"
              WHERE tk."keywordId" = :keywordId
                AND (EXISTS (SELECT 1 FROM "MediaTag" mt
                              CROSS JOIN ${MEDIA_VISIBLE}
                                 ON m."id" = mt."mediaId" AND ${VISIBLE_TO_VIEWER}
                              WHERE mt."tagId" = t."id")
                     OR EXISTS (SELECT 1 FROM "TagPicture" p
                                  LEFT JOIN "Media" i ON i."id" = p."mediaId"
                                 WHERE p."tagId" = t."id"
                                   AND (p."mediaId" IS NULL OR (i."listable" = 1
                                        AND i."listRootId" IN
                                            (SELECT value FROM json_each(:rootIds))))))
              ORDER BY (t.rowid * :a + :b) % :prime`
        )
        .all({ keywordId, ...viewerParams(viewer), ...shuffle }) as PrintCarrierRow[];
};
