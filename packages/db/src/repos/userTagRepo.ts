import { db } from "../db.js";

/**
 * A viewer's own marks on a tag (§6 "Favourite tags").
 *
 * Every function takes `userId` explicitly. Rows are created on demand, like `UserMedia`'s: a
 * person who has never marked a tag has no row, which is why the browse query LEFT JOINs.
 * Visibility is not decided here -- the service checks the tag is one the viewer can see.
 */

/** Hearts a tag or takes the heart off; `favoritedAt` is when the heart that stands went on. */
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
                       "updatedAt" = CURRENT_TIMESTAMP`
    ).run({ userId, tagId, favorite: favorite ? 1 : null });
};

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
