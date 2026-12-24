import { NAME_AUTO_TAG_FIELDS, type NameAutoTagPerformer } from "@private-stock/core";

import { db } from "../db.js";

/**
 * Tagging from a name, by itself (§5d): the items a performer's name would tag, and what the rule
 * needs to know about each performer. Prepared reads only -- the rule is `nameAutoTags` in core,
 * and the writes are the ordinary tag batch.
 */

const fieldList = (fields: readonly string[]): string =>
    fields.map((field) => `'${field}'`).join(", ");

const FIELDS = fieldList(NAME_AUTO_TAG_FIELDS);

/** What the query joins a performer's aliases with: `char(10)`, a newline. */
const ALIAS_SEPARATOR = String.fromCharCode(10);

export interface NameCandidate {
    mediaId: string;
    tagId: string;
}

/**
 * Every (item, performer) pair whose counted fields name a library performer the item does not
 * carry and was not refused for, in that performer's own room. `domain` narrows to one room; null
 * is every room, as the worker reads it.
 */
export const candidates = (domain: string | null): NameCandidate[] =>
    db
        .prepare(
            `SELECT DISTINCT mm."mediaId", mm."tagId"
               FROM "MediaMention" mm
               JOIN "Tag" t ON t."id" = mm."tagId"
                AND t."kind" = 'performer' AND t."ownerId" IS NULL AND t."unnamed" IS NULL
               JOIN "Media" m ON m."id" = mm."mediaId" AND m."listable" = 1
               JOIN "MediaRoot" r ON r."id" = m."listRootId" AND r."domain" = t."domain"
              WHERE mm."field" IN (${FIELDS})
                AND (:domain IS NULL OR t."domain" = :domain)
                AND NOT EXISTS (SELECT 1 FROM "MediaTag" mt
                                 WHERE mt."mediaId" = mm."mediaId" AND mt."tagId" = mm."tagId")
                AND NOT EXISTS (SELECT 1 FROM "ItemRefusal" ir
                                 WHERE ir."mediaId" = mm."mediaId" AND ir."tagId" = mm."tagId")`
        )
        .all({ domain }) as NameCandidate[];

/**
 * What the rule reads of each performer: their names, how many of their named items a person
 * tagged (`source = 'user'`, so neither faces nor this rule earn it for them), whether any named
 * item was refused for them, and whether one of their names is another tag's in their room.
 * Earning counts the named items of `fields`: the filename rule's own by default; a name on screen
 * counts on-screen text too (`NAME_SCREEN_TRUST_FIELDS`). A refusal counts in any field.
 */
export const performers = (
    tagIds: readonly string[],
    fields: readonly string[] = NAME_AUTO_TAG_FIELDS
): NameAutoTagPerformer[] => {
    if (tagIds.length === 0) return [];

    const named = fieldList(fields);

    const rows = db
        .prepare(
            `WITH "names"("tagId", "nameNorm") AS (
                 SELECT t."id", t."nameNorm" FROM "Tag" t WHERE t."id" IN (SELECT value FROM json_each(:ids))
                 UNION
                 SELECT a."tagId", a."nameNorm" FROM "TagAlias" a
                  WHERE a."tagId" IN (SELECT value FROM json_each(:ids))
             )
             SELECT t."id" AS "tagId", t."name",
                    (SELECT group_concat(a."name", char(10)) FROM "TagAlias" a
                      WHERE a."tagId" = t."id") AS "aliases",
                    (SELECT count(DISTINCT mt."mediaId") FROM "MediaTag" mt
                      WHERE mt."tagId" = t."id" AND mt."source" = 'user'
                        AND EXISTS (SELECT 1 FROM "MediaMention" mm
                                     WHERE mm."mediaId" = mt."mediaId" AND mm."tagId" = t."id"
                                       AND mm."field" IN (${named}))) AS "earned",
                    EXISTS (SELECT 1 FROM "ItemRefusal" ir
                              JOIN "MediaMention" mm
                                ON mm."mediaId" = ir."mediaId" AND mm."tagId" = ir."tagId"
                             WHERE ir."tagId" = t."id") AS "refused",
                    EXISTS (SELECT 1 FROM "names" n
                              JOIN "Tag" o ON o."domain" = t."domain" AND o."id" <> t."id"
                               AND o."unnamed" IS NULL
                              LEFT JOIN "TagAlias" oa ON oa."tagId" = o."id"
                             WHERE n."tagId" = t."id"
                               AND (o."nameNorm" = n."nameNorm" OR oa."nameNorm" = n."nameNorm"))
                      AS "clash"
               FROM "Tag" t
              WHERE t."id" IN (SELECT value FROM json_each(:ids))`
        )
        .all({ ids: JSON.stringify(tagIds) }) as {
        tagId: string;
        name: string;
        aliases: string | null;
        earned: number;
        refused: number;
        clash: number;
    }[];

    return rows.map((row) => ({
        tagId: row.tagId,
        name: row.name,
        // Their own name and every alias: the strongest of them decides.
        names: [row.name, ...(row.aliases ? row.aliases.split(ALIAS_SEPARATOR) : [])],
        earned: row.earned,
        refused: row.refused === 1,
        clash: row.clash === 1,
    }));
};
