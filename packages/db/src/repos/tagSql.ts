import { tagNameMatchSql } from "../tagNameMatch.js";

/**
 * SQL fragments for "does this item carry these tags", shared by the library and the clip browser.
 *
 * Both ask the same question of `MediaTag` -- the clip browser's "Video has" field is the library's
 * tag filter pointed at a clip's video -- so the visibility rule lives once. `mediaIdExpr` names
 * the column holding the item's id in the caller's query: `m."id"` in the library, `c."mediaId"`
 * for a clip.
 */

/** Assignments the viewer can see: the library's, and their own private ones (§6). */
const VISIBLE_ASSIGNMENT = `("userId" IS NULL OR "userId" = :userId)`;

/** Whether the item carries any of these tags, in a system the viewer can see. */
export const anyTagSql = (placeholders: string[], mediaIdExpr = `m."id"`): string =>
    `EXISTS (SELECT 1 FROM "MediaTag"
              WHERE "mediaId" = ${mediaIdExpr} AND "tagId" IN (${placeholders.join(", ")})
                AND ${VISIBLE_ASSIGNMENT})`;

/** Whether the item carries every one of these tags. The flat `tags` filter's shape. */
export const allTagsSql = (
    placeholders: string[],
    countParam: string,
    mediaIdExpr = `m."id"`
): string => `${mediaIdExpr} IN (${allTagsIdsSql(placeholders, countParam)})`;

/** The ids of the items carrying all of some tags, one row each: `allTagsSql`'s own list. */
export const allTagsIdsSql = (placeholders: string[], countParam: string): string =>
    `SELECT "mediaId" FROM "MediaTag"
                 WHERE "tagId" IN (${placeholders.join(", ")}) AND ${VISIBLE_ASSIGNMENT}
                 GROUP BY "mediaId"
                HAVING count(DISTINCT "tagId") = :${countParam}`;

/**
 * The performers and sources carrying keywords (§6 "Keywords on performers and sources"), as a
 * parenthesised list of tag ids: any of the keywords in `idsParam` (a JSON array), or with
 * `allCountParam` -- how many there are -- every one of them on the same tag. Somebody else's
 * private keyword describes nothing, so a shared filter cannot tell its reader what it is on.
 */
export const describedTagsSql = (
    idsParam: string,
    allCountParam: string | null,
    viewerParam: string
): string =>
    `(SELECT tk."tagId" FROM "TagKeyword" tk
        JOIN "Tag" kw ON kw."id" = tk."keywordId"
             AND (kw."ownerId" IS NULL OR kw."ownerId" = ${viewerParam})
       WHERE tk."keywordId" IN (SELECT value FROM json_each(${idsParam}))
       GROUP BY tk."tagId"${allCountParam === null ? "" : ` HAVING count(*) = ${allCountParam}`})`;

/**
 * The items carrying a performer, or a source, that carries keywords. Always a list gathered once
 * from the keywords' end, never a condition probed per item: on the NAS the count was 2-20 ms
 * this way round and 0.9-8 s the other (§20 "Keywords on performers, asked of items").
 * `CROSS JOIN` keeps that order, which SQLite never changes.
 */
export const describedItemsSql = (
    /** Performers or sources, or null for either. */
    kindParam: string | null,
    idsParam: string,
    allCountParam: string | null
): string =>
    `(SELECT dmt."mediaId" FROM ${describedTagsSql(idsParam, allCountParam, ":userId")} d
        ${kindParam === null ? "" : `CROSS JOIN "Tag" dt ON dt."id" = d."tagId" AND dt."kind" = ${kindParam}`}
        CROSS JOIN "MediaTag" dmt ON dmt."tagId" = d."tagId" AND dmt."userId" IS NULL)`;

/**
 * The performers and sources a searched word finds by their keywords (§5c "Found through a
 * performer"), as a parenthesised list of tag ids. The word is matched on a keyword's name or an
 * alias as in any tag box (`tagNameMatchSql`), and only on keywords the viewer can see.
 */
export const tagsKeywordedSql = (words: string, squashed: string): string =>
    `(SELECT DISTINCT tk."tagId" FROM "TagKeyword" tk
        JOIN "Tag" kw ON kw."id" = tk."keywordId"
             AND (kw."ownerId" IS NULL OR kw."ownerId" = :userId)
       WHERE ${tagNameMatchSql("kw", words, squashed)}
          OR EXISTS (SELECT 1 FROM "TagAlias" ka
                      WHERE ka."tagId" = kw."id" AND ${tagNameMatchSql("ka", words, squashed)}))`;

/** The items carrying any of a list of performers or sources, gathered once (`describedItemsSql`). */
export const itemsCarryingSql = (tags: string): string =>
    `(SELECT cmt."mediaId" FROM ${tags} c
        CROSS JOIN "MediaTag" cmt ON cmt."tagId" = c."tagId" AND cmt."userId" IS NULL)`;

/**
 * The items a keyword is found on, wherever it is looked for: any of `idsParam` (a JSON array) on
 * the item itself, or on a performer or source it carries. A list, like `describedItemsSql`.
 */
export const keywordedItemsSql = (idsParam: string): string =>
    `(SELECT "mediaId" FROM "MediaTag"
       WHERE "tagId" IN (SELECT value FROM json_each(${idsParam})) AND ${VISIBLE_ASSIGNMENT}
      UNION ALL
      SELECT "mediaId" FROM ${describedItemsSql(null, idsParam, null)})`;
