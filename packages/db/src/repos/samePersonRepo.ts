import type { SamePersonFinding, SamePersonInput, SamePersonKind } from "@private-stock/core";

import { db } from "../db.js";
import { SETTLED_BY_TAG } from "./appearanceRepo.js";

/**
 * One person, two tags (§5f "One person, two tags"): what the detectors read, the pairs they found
 * at the last references run, and the decisions about them.
 *
 * The pairs are stored -- replaced whole by the worker after each references run -- because the
 * Review link shows how many are waiting, on every page an administrator opens, and a count of a
 * table of a dozen rows costs nothing where running the detectors would not. Decisions are keyed by
 * the pair whichever way round, so a pair found again the other way, or by another detector, is
 * still decided.
 */

/**
 * What the detectors read: the library's performers, their tags on items the library shows, and
 * every person in those items with who they are taken to be -- a face of theirs confirmed as
 * somebody, else settled by a tag the item carries (§5f "Settled by a tag").
 */
export const detectorInputs = (): Omit<SamePersonInput, "anchors"> => {
    const performers = db
        .prepare(
            `SELECT "id" AS "tagId", "domain" FROM "Tag"
              WHERE "kind" = 'performer' AND "ownerId" IS NULL`
        )
        .all() as SamePersonInput["performers"];

    const tagged = db
        .prepare(
            `SELECT mt."mediaId", mt."tagId"
               FROM "MediaTag" mt
               JOIN "Tag" g ON g."id" = mt."tagId" AND g."kind" = 'performer' AND g."ownerId" IS NULL
               JOIN "Media" m ON m."id" = mt."mediaId" AND m."listable" = 1
              WHERE mt."userId" IS NULL`
        )
        .all() as SamePersonInput["tagged"];

    const people = db
        .prepare(
            `SELECT a."mediaId",
                    coalesce(
                        (SELECT f."tagId" FROM "Face" f
                          WHERE f."appearanceId" = a."id" AND f."tagId" IS NOT NULL
                          GROUP BY f."tagId" ORDER BY count(*) DESC, f."tagId" LIMIT 1),
                        CASE WHEN ${SETTLED_BY_TAG} THEN a."matchTagId" END
                    ) AS "claim"
               FROM "FaceAppearance" a
               JOIN "Media" m ON m."id" = a."mediaId" AND m."listable" = 1
              WHERE (a."legible" = 1 OR a."faceCount" >= 2)
                AND EXISTS (SELECT 1 FROM "MediaTag" mt
                              JOIN "Tag" g ON g."id" = mt."tagId" AND g."kind" = 'performer'
                             WHERE mt."mediaId" = a."mediaId" AND mt."userId" IS NULL)`
        )
        .all() as SamePersonInput["people"];

    return { performers, tagged, people };
};

/** The pairs found, in the detectors' order, replacing the last run's. */
export const replacePairs = (findings: readonly SamePersonFinding[]): void => {
    const insert = db.prepare(
        `INSERT OR IGNORE INTO "SamePersonPair"
             ("tagId", "otherTagId", "domain", "kind", "rank", "similarity", "items", "outOf")
         VALUES (@tagId, @otherTagId, @domain, @kind, @rank, @similarity, @items, @outOf)`
    );

    db.transaction(() => {
        db.prepare(`DELETE FROM "SamePersonPair"`).run();
        findings.forEach((finding, rank) => insert.run({ ...finding, rank }));
    })();
};

export type SamePersonState = "later" | "different";

export interface PairRow {
    tagId: string;
    otherTagId: string;
    domain: string;
    kind: SamePersonKind;
    similarity: number | null;
    items: number | null;
    outOf: number | null;
    state: SamePersonState | null;
    /** The evidence in items when it was put off, for "N more since". */
    decidedItems: number | null;
}

const DECISION_JOIN = `
    LEFT JOIN "SamePersonDecision" d
           ON d."tagIdLow" = min(p."tagId", p."otherTagId")
          AND d."tagIdHigh" = max(p."tagId", p."otherTagId")`;

/** The room's pairs with what was decided of each, in the detectors' order. */
export const pairs = (domain: string): PairRow[] =>
    db
        .prepare(
            `SELECT p."tagId", p."otherTagId", p."domain", p."kind", p."similarity", p."items", p."outOf",
                    d."state", d."items" AS "decidedItems"
               FROM "SamePersonPair" p ${DECISION_JOIN}
              WHERE p."domain" = ?
              ORDER BY p."rank"`
        )
        .all(domain) as PairRow[];

/** How many of the room's pairs nobody has decided about: what the Review link says. */
export const waitingCount = (domain: string): number =>
    db
        .prepare(
            `SELECT count(*) FROM "SamePersonPair" p ${DECISION_JOIN}
              WHERE p."domain" = ? AND d."state" IS NULL`
        )
        .pluck()
        .get(domain) as number;

/** One stored pair, either way round. */
export const findPair = (a: string, b: string): PairRow | undefined =>
    db
        .prepare(
            `SELECT p."tagId", p."otherTagId", p."domain", p."kind", p."similarity", p."items", p."outOf",
                    d."state", d."items" AS "decidedItems"
               FROM "SamePersonPair" p ${DECISION_JOIN}
              WHERE (p."tagId" = ? AND p."otherTagId" = ?) OR (p."tagId" = ? AND p."otherTagId" = ?)`
        )
        .get(a, b, b, a) as PairRow | undefined;

/** Later, or Different people; a second decision replaces the first. */
export const decide = (input: {
    tagId: string;
    otherTagId: string;
    state: SamePersonState;
    items: number | null;
    userId: string;
}): void => {
    const [low, high] =
        input.tagId < input.otherTagId
            ? [input.tagId, input.otherTagId]
            : [input.otherTagId, input.tagId];

    db.prepare(
        `INSERT INTO "SamePersonDecision" ("tagIdLow", "tagIdHigh", "state", "items", "decidedByUserId")
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT ("tagIdLow", "tagIdHigh") DO UPDATE SET
             "state" = excluded."state", "items" = excluded."items",
             "decidedByUserId" = excluded."decidedByUserId", "decidedAt" = CURRENT_TIMESTAMP`
    ).run(low, high, input.state, input.items, input.userId);
};

/** Bring a decided pair back to waiting. */
export const bringBack = (a: string, b: string): void => {
    db.prepare(
        `DELETE FROM "SamePersonDecision"
          WHERE "tagIdLow" = min(?, ?) AND "tagIdHigh" = max(?, ?)`
    ).run(a, b, a, b);
};

interface CountRow {
    tagId: string;
    count: number;
}

/** Each performer's items the library shows: what a pair's two sides and the merge say. */
export const itemCounts = (tagIds: readonly string[]): Map<string, number> => {
    if (tagIds.length === 0) return new Map();

    const rows = db
        .prepare(
            `SELECT mt."tagId", count(*) AS "count"
               FROM "MediaTag" mt
               JOIN "Media" m ON m."id" = mt."mediaId" AND m."listable" = 1
              WHERE mt."userId" IS NULL AND mt."tagId" IN (${tagIds.map(() => "?").join(", ")})
              GROUP BY mt."tagId"`
        )
        .all(...tagIds) as CountRow[];

    return new Map(rows.map((row) => [row.tagId, row.count]));
};
