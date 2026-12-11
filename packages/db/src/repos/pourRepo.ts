import { db } from "../db.js";
import { NEVER_OPENED } from "./userMediaRepo.js";

/**
 * The pours (§14j): one row for each, holding what was dealt as JSON.
 *
 * Written once, when it is asked for, and never edited: a pour holds still while it is watched,
 * and what has been judged in it shows through the items' own state.
 */

export interface PourRow {
    id: string;
    itemsJson: string;
    /** When it was poured, as an ISO instant. */
    pouredAt: string;
}

/** Keeps a pour. */
export const save = (id: string, userId: string, domain: string, itemsJson: string): void => {
    db.prepare(
        `INSERT INTO "Pour" ("id", "userId", "domain", "itemsJson") VALUES (?, ?, ?, ?)`
    ).run(id, userId, domain, itemsJson);
};

/** This viewer's pours in this room, newest first. A handful: `prune` keeps it so. */
export const list = (userId: string, domain: string): PourRow[] =>
    db
        .prepare(
            `SELECT "id", "itemsJson",
                    strftime('%Y-%m-%dT%H:%M:%SZ', "createdAt") AS "pouredAt"
               FROM "Pour" WHERE "userId" = ? AND "domain" = ?
              ORDER BY "createdAt" DESC, "rowid" DESC`
        )
        .all(userId, domain) as PourRow[];

/** Forgets all but the newest `keep` in this room. */
export const prune = (userId: string, domain: string, keep: number): void => {
    db.prepare(
        `DELETE FROM "Pour" WHERE "id" IN (
            SELECT "id" FROM "Pour" WHERE "userId" = ? AND "domain" = ?
             ORDER BY "createdAt" DESC, "rowid" DESC LIMIT -1 OFFSET ?)`
    ).run(userId, domain, keep);
};

/**
 * Performers this viewer loves and has not visited (§14j): at least two of their videos hearted
 * or rated four and up, none viewed in `days` days, and at least one never opened -- something
 * of theirs still to pour.
 *
 * Within the libraries the viewer can reach, counting public tags and the viewer's own. Hidden
 * items are left to the reads that deal from these performers, which apply it as every list does.
 */
export const lovedColdPerformers = (userId: string, rootIds: string[], days: number): string[] => {
    if (rootIds.length === 0) return [];

    return db
        .prepare(
            `SELECT t."id"
               FROM "Tag" t
               JOIN "MediaTag" mt ON mt."tagId" = t."id"
                    AND (mt."userId" IS NULL OR mt."userId" = :userId)
               JOIN "Media" m ON m."id" = mt."mediaId" AND m."listable" = 1 AND m."kind" = 'video'
                    AND m."listRootId" IN (SELECT "value" FROM json_each(:roots))
               LEFT JOIN "UserMedia" um ON um."mediaId" = m."id" AND um."userId" = :userId
              WHERE t."kind" = 'performer'
              GROUP BY t."id"
             HAVING sum(um."favorite" IS NOT NULL OR coalesce(um."rating", 0) >= 4) >= 2
                AND coalesce(max(um."lastViewedAt"), '') < datetime('now', '-' || :days || ' days')
                AND sum(${NEVER_OPENED}) > 0
              ORDER BY t."id"`
        )
        .pluck()
        .all({ userId, roots: JSON.stringify(rootIds), days }) as string[];
};

/** When this viewer last saw each item, for the notes a pour keeps. Missing means never. */
export const lastViewed = (userId: string, mediaIds: string[]): Map<string, string> =>
    new Map(
        (
            db
                .prepare(
                    `SELECT "mediaId", "lastViewedAt" FROM "UserMedia"
                      WHERE "userId" = ? AND "lastViewedAt" IS NOT NULL
                        AND "mediaId" IN (SELECT "value" FROM json_each(?))`
                )
                .all(userId, JSON.stringify(mediaIds)) as {
                mediaId: string;
                lastViewedAt: string;
            }[]
        ).map((row) => [row.mediaId, row.lastViewedAt])
    );
