import { db } from "../db.js";
import { NEVER_OPENED } from "./userMediaRepo.js";

/**
 * The daily pour (§14j): one row per person, room and day, holding what was dealt as JSON.
 *
 * Written once, the first time a day's pour is asked for, and never edited: the pour holds still
 * while it is watched, and what has been judged in it shows through the items' own state.
 */

export const find = (userId: string, domain: string, day: string): string | undefined =>
    (
        db
            .prepare(
                `SELECT "itemsJson" FROM "DailyPour"
                  WHERE "userId" = ? AND "domain" = ? AND "day" = ?`
            )
            .get(userId, domain, day) as { itemsJson: string } | undefined
    )?.itemsJson;

/**
 * Keeps the first pour of a day and ignores any later one: two tabs dealing at once must agree,
 * and the caller reads the row back rather than trusting its own deal.
 */
export const save = (userId: string, domain: string, day: string, itemsJson: string): void => {
    db.prepare(
        `INSERT INTO "DailyPour" ("userId", "domain", "day", "itemsJson")
         VALUES (?, ?, ?, ?)
         ON CONFLICT("userId", "domain", "day") DO NOTHING`
    ).run(userId, domain, day, itemsJson);
};

/** The days with a pour in this room, newest first. */
export const days = (userId: string, domain: string): string[] =>
    db
        .prepare(
            `SELECT "day" FROM "DailyPour" WHERE "userId" = ? AND "domain" = ? ORDER BY "day" DESC`
        )
        .pluck()
        .all(userId, domain) as string[];

/** Forgets pours before `fromDay`. Days sort as text, being `YYYY-MM-DD`. */
export const pruneBefore = (userId: string, domain: string, fromDay: string): void => {
    db.prepare(`DELETE FROM "DailyPour" WHERE "userId" = ? AND "domain" = ? AND "day" < ?`).run(
        userId,
        domain,
        fromDay
    );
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
