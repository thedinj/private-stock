import {
    NotFoundError,
    ValidationError,
    isDescribedKind,
    type DescribedKind,
    type DomainKind,
} from "@private-stock/core";

import { db } from "../db.js";

/**
 * Keywords on performers and sources (§6 "Keywords on performers and sources").
 *
 * One level only: a keyword describes a performer or a source, never another keyword. Both are
 * tags of one room. A public keyword's assignment is everybody's and a private one's is its
 * owner's, which the keyword's own "ownerId" says -- so there is no scope column to disagree with
 * it, and every read here takes the viewer and leaves out other people's private keywords.
 */

/** Keywords the viewer can see, as a condition on the keyword's own row. */
const visibleKeyword = (alias: string, viewerParam: string): string =>
    `(${alias}."ownerId" IS NULL OR ${alias}."ownerId" = ${viewerParam})`;

export interface CarriedKeywordRow {
    tagId: string;
    name: string;
    private: 1 | null;
    /** How many of the tags asked about carry it. */
    count: number;
}

/** The keywords any of these tags carry, public before private, then by name. */
export const carriedBy = (tagIds: string[], viewerId: string): CarriedKeywordRow[] =>
    db
        .prepare(
            `SELECT kw."id" AS "tagId", kw."name", iif(kw."ownerId" IS NULL, NULL, 1) AS "private",
                    count(*) AS "count"
               FROM "TagKeyword" tk
               JOIN "Tag" kw ON kw."id" = tk."keywordId" AND ${visibleKeyword("kw", ":viewer")}
              WHERE tk."tagId" IN (SELECT value FROM json_each(:ids))
              GROUP BY kw."id"
              ORDER BY kw."ownerId" IS NOT NULL, kw."name" COLLATE NOCASE, kw."id"`
        )
        .all({ ids: JSON.stringify(tagIds), viewer: viewerId }) as CarriedKeywordRow[];

export interface KeywordInUseRow {
    tagId: string;
    name: string;
    private: 1 | null;
    /** How many of the kind's tags carry it. */
    uses: number;
}

/** Every keyword on a performer, or on a source, in one room: the most used first. */
export const inUse = (
    domain: DomainKind,
    kind: DescribedKind,
    viewerId: string
): KeywordInUseRow[] =>
    db
        .prepare(
            `SELECT kw."id" AS "tagId", kw."name", iif(kw."ownerId" IS NULL, NULL, 1) AS "private",
                    count(*) AS "uses"
               FROM "TagKeyword" tk
               JOIN "Tag" kw ON kw."id" = tk."keywordId" AND kw."domain" = :domain
                    AND ${visibleKeyword("kw", ":viewer")}
               JOIN "Tag" t ON t."id" = tk."tagId" AND t."kind" = :kind
              GROUP BY kw."id"
              ORDER BY "uses" DESC, kw."name" COLLATE NOCASE, kw."id"`
        )
        .all({ domain, kind, viewer: viewerId }) as KeywordInUseRow[];

export interface DescribedTagRow {
    id: string;
    name: string;
    kind: DescribedKind;
    /** How many of its kind carry the keyword, the same on every row of a kind. */
    total: number;
}

/**
 * The performers and sources a keyword is on: the first few of each kind by name, with how many
 * there are. The caller has already checked that the viewer can see the keyword.
 */
export const describedBy = (keywordId: string, perKind: number): DescribedTagRow[] =>
    db
        .prepare(
            `SELECT "id", "name", "kind", "total" FROM (
                 SELECT t."id", t."name", t."kind",
                        count(*) OVER (PARTITION BY t."kind") AS "total",
                        row_number() OVER (
                            PARTITION BY t."kind" ORDER BY t."name" COLLATE NOCASE, t."id"
                        ) AS "place"
                   FROM "TagKeyword" tk
                   JOIN "Tag" t ON t."id" = tk."tagId"
                  WHERE tk."keywordId" = ?
             )
             WHERE "place" <= ?
             ORDER BY "kind", "place"`
        )
        .all(keywordId, perKind) as DescribedTagRow[];

/** How many performers and sources each of these keywords is on; one on none has no entry. */
export const describedCounts = (
    keywordIds: string[]
): Map<string, { performer: number; source: number }> => {
    const rows = db
        .prepare(
            `SELECT tk."keywordId" AS "id", sum(t."kind" = 'performer') AS "performer",
                    sum(t."kind" = 'source') AS "source"
               FROM "TagKeyword" tk JOIN "Tag" t ON t."id" = tk."tagId"
              WHERE tk."keywordId" IN (SELECT value FROM json_each(?))
              GROUP BY tk."keywordId"`
        )
        .all(JSON.stringify(keywordIds)) as { id: string; performer: number; source: number }[];

    return new Map(rows.map(({ id, performer, source }) => [id, { performer, source }]));
};

/** Which of these performers and sources carry a keyword the caller knows the viewer can see. */
export const carriersAmong = (keywordId: string, tagIds: string[]): Set<string> =>
    new Set(
        db
            .prepare(
                `SELECT "tagId" FROM "TagKeyword"
                  WHERE "keywordId" = ? AND "tagId" IN (SELECT value FROM json_each(?))`
            )
            .pluck()
            .all(keywordId, JSON.stringify(tagIds)) as string[]
    );

/** Which of these tags are keywords: the only picks that may be found on a performer or source. */
export const keywordsAmong = (tagIds: string[]): Set<string> =>
    new Set(
        tagIds.length === 0
            ? []
            : (db
                  .prepare(
                      `SELECT "id" FROM "Tag"
                        WHERE "id" IN (SELECT value FROM json_each(?)) AND "kind" = 'tag'`
                  )
                  .pluck()
                  .all(JSON.stringify(tagIds)) as string[])
    );

const kindAndRoom = (tagId: string): { kind: string; domain: string } => {
    const row = db.prepare(`SELECT "kind", "domain" FROM "Tag" WHERE "id" = ?`).get(tagId) as
        { kind: string; domain: string } | undefined;

    if (!row) {
        throw new NotFoundError("Tag not found");
    }

    return row;
};

/**
 * Puts a keyword on these performers or sources; one already there stays as it was. Returns how
 * many gained it. Refuses anything but a keyword on a performer or a source of its own room.
 */
export const add = (tagIds: string[], keywordId: string, createdById: string | null): number =>
    db.transaction((): number => {
        const keyword = kindAndRoom(keywordId);

        if (keyword.kind !== "tag") {
            throw new ValidationError("Only a keyword can describe a performer or a source");
        }

        const insert = db.prepare(
            `INSERT OR IGNORE INTO "TagKeyword" ("tagId", "keywordId", "createdById")
             VALUES (?, ?, ?)`
        );
        let added = 0;

        for (const tagId of tagIds) {
            const tag = kindAndRoom(tagId);

            if (!isDescribedKind(tag.kind)) {
                throw new ValidationError("Only performers and sources can carry keywords");
            }

            if (tag.domain !== keyword.domain) {
                throw new ValidationError("That keyword belongs to another room's vocabulary");
            }

            added += insert.run(tagId, keywordId, createdById).changes;
        }

        return added;
    })();

/** Takes a keyword off these tags. Retiring a keyword left on nothing is the caller's. */
export const remove = (tagIds: string[], keywordId: string): number =>
    db
        .prepare(
            `DELETE FROM "TagKeyword"
              WHERE "keywordId" = ? AND "tagId" IN (SELECT value FROM json_each(?))`
        )
        .run(keywordId, JSON.stringify(tagIds)).changes;

/**
 * Moves a tag's keywords, and what it describes as a keyword, onto the tag it is folded into. A
 * pair the survivor already has stays as it was; the source's goes with its cascade.
 */
export const carryKeywords = (fromTagId: string, toTagId: string): void => {
    db.prepare(`UPDATE OR IGNORE "TagKeyword" SET "tagId" = ? WHERE "tagId" = ?`).run(
        toTagId,
        fromTagId
    );
    db.prepare(`UPDATE OR IGNORE "TagKeyword" SET "keywordId" = ? WHERE "keywordId" = ?`).run(
        toTagId,
        fromTagId
    );
};

/**
 * Drops what a tag's new facet cannot have: a performer refiled as a keyword carries none, and a
 * keyword refiled as a performer describes nothing.
 */
export const dropForKind = (tagId: string, kind: string): void => {
    if (!isDescribedKind(kind)) {
        db.prepare(`DELETE FROM "TagKeyword" WHERE "tagId" = ?`).run(tagId);
    }

    if (kind !== "tag") {
        db.prepare(`DELETE FROM "TagKeyword" WHERE "keywordId" = ?`).run(tagId);
    }
};
