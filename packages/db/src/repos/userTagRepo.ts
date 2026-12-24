import type { DomainKind } from "@private-stock/core";

import { db } from "../db.js";

/**
 * A viewer's own marks on a tag (§6 "Favourite tags").
 *
 * Every function takes `userId` explicitly. Rows are created on demand, like `UserMedia`'s: a
 * person who has never marked a tag has no row, which is why the browse query LEFT JOINs.
 * Visibility is not decided here -- the service checks the tag is one the viewer can see.
 */

/**
 * Hearts a tag or takes the heart off; `favoritedAt` is when the heart that stands went on.
 * Honors go with the heart, since they imply it (§6 "Honors").
 */
// Booleans are 1 or NULL, never 0 — the partial index depends on it.
export const setFavorite = (userId: string, tagId: string, favorite: boolean): void => {
    db.prepare(
        `INSERT INTO "UserTag" ("userId", "tagId", "favorite", "favoritedAt", "updatedAt")
         VALUES (:userId, :tagId, :favorite,
                 CASE WHEN :favorite IS NOT NULL THEN CURRENT_TIMESTAMP END, CURRENT_TIMESTAMP)
         ON CONFLICT("userId", "tagId")
         DO UPDATE SET "favoritedAt" = CASE
                           WHEN excluded."favorite" IS NULL THEN NULL
                           ELSE coalesce("UserTag"."favoritedAt", excluded."favoritedAt")
                       END,
                       "favorite" = excluded."favorite",
                       "honored" = iif(excluded."favorite" IS NULL, NULL, "UserTag"."honored"),
                       "honoredAt" = iif(excluded."favorite" IS NULL, NULL, "UserTag"."honoredAt"),
                       "updatedAt" = CURRENT_TIMESTAMP`
    ).run({ userId, tagId, favorite: favorite ? 1 : null });
};

/** Honors a tag, hearting it too, or rescinds the honors and leaves the heart. */
export const setHonored = (userId: string, tagId: string, honored: boolean): void => {
    db.transaction(() => {
        if (honored) setFavorite(userId, tagId, true);

        db.prepare(
            `UPDATE "UserTag"
                SET "honored" = :honored,
                    "honoredAt" = CASE WHEN :honored IS NOT NULL
                                       THEN coalesce("honoredAt", CURRENT_TIMESTAMP) END,
                    "updatedAt" = CURRENT_TIMESTAMP
              WHERE "userId" = :userId AND "tagId" = :tagId`
        ).run({ userId, tagId, honored: honored ? 1 : null });
    })();
};

export const isHonored = (userId: string, tagId: string): boolean =>
    db
        .prepare(
            `SELECT 1 FROM "UserTag"
              WHERE "userId" = ? AND "tagId" = ? AND "honored" IS NOT NULL`
        )
        .get(userId, tagId) !== undefined;

export const isFavorite = (userId: string, tagId: string): boolean =>
    db
        .prepare(
            `SELECT 1 FROM "UserTag"
              WHERE "userId" = ? AND "tagId" = ? AND "favorite" IS NOT NULL`
        )
        .get(userId, tagId) !== undefined;

/** Which of these tags the viewer has marked: Insights reads every entry's heart at once. */
export const favoritesAmong = (userId: string, tagIds: string[]): Set<string> =>
    new Set(
        db
            .prepare(
                `SELECT "tagId" FROM "UserTag" INDEXED BY "idx_UserTag_favorite"
                  WHERE "userId" = ? AND "favorite" IS NOT NULL
                    AND "tagId" IN (SELECT value FROM json_each(?))`
            )
            .pluck()
            .all(userId, JSON.stringify(tagIds)) as string[]
    );

/**
 * Notes that somebody has just filtered by a tag (§14e "Which chips a facet shows"). Kept to the
 * millisecond, so two picks in one second still come back in the order they were made.
 */
export const recordPick = (userId: string, tagId: string): void => {
    db.prepare(
        `INSERT INTO "UserTag" ("userId", "tagId", "pickedAt", "updatedAt")
         VALUES (:userId, :tagId, strftime('%Y-%m-%d %H:%M:%f', 'now'), CURRENT_TIMESTAMP)
         ON CONFLICT("userId", "tagId")
         DO UPDATE SET "pickedAt" = excluded."pickedAt", "updatedAt" = CURRENT_TIMESTAMP`
    ).run({ userId, tagId });
};

/** A tag somebody prefers to see as a chip, and its facet. */
export interface PreferredTagRow {
    tagId: string;
    kind: string;
}

/**
 * Somebody's last few picks in each facet of one room, most recent first (§14e). The tags they
 * can see only: the library's, and their own private ones.
 */
export const recentPicks = (
    domain: DomainKind,
    userId: string,
    perKind: number
): PreferredTagRow[] =>
    db
        .prepare(
            `SELECT "tagId", "kind" FROM (
                 SELECT ut."tagId", t."kind",
                        ut."pickedAt",
                        row_number() OVER (
                            PARTITION BY t."kind" ORDER BY ut."pickedAt" DESC
                        ) AS "rank"
                   FROM "UserTag" ut INDEXED BY "idx_UserTag_picked"
                   JOIN "Tag" t ON t."id" = ut."tagId" AND t."domain" = :domain
                        AND (t."ownerId" IS NULL OR t."ownerId" = :userId)
                  WHERE ut."userId" = :userId AND ut."pickedAt" IS NOT NULL
             )
              WHERE "rank" <= :perKind
              ORDER BY "pickedAt" DESC`
        )
        .all({ domain, userId, perKind }) as PreferredTagRow[];

/** Somebody's favourite tags in one room, earliest heart first (§6 "Favourite tags"). */
export const favoriteTags = (domain: DomainKind, userId: string): PreferredTagRow[] =>
    db
        .prepare(
            `SELECT ut."tagId", t."kind"
               FROM "UserTag" ut INDEXED BY "idx_UserTag_favorite"
               JOIN "Tag" t ON t."id" = ut."tagId" AND t."domain" = :domain
                    AND (t."ownerId" IS NULL OR t."ownerId" = :userId)
              WHERE ut."userId" = :userId AND ut."favorite" IS NOT NULL
              ORDER BY ut."favoritedAt", ut."tagId"`
        )
        .all({ domain, userId }) as PreferredTagRow[];

/** The tags somebody has honored in one room, the earliest first (§6 "Honors"). */
export const honoredTags = (domain: DomainKind, userId: string): PreferredTagRow[] =>
    db
        .prepare(
            `SELECT ut."tagId", t."kind"
               FROM "UserTag" ut INDEXED BY "idx_UserTag_honored"
               JOIN "Tag" t ON t."id" = ut."tagId" AND t."domain" = :domain
                    AND (t."ownerId" IS NULL OR t."ownerId" = :userId)
              WHERE ut."userId" = :userId AND ut."honored" IS NOT NULL
              ORDER BY ut."honoredAt", ut."tagId"`
        )
        .all({ domain, userId }) as PreferredTagRow[];
