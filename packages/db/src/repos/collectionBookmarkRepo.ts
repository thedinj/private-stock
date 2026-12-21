import type { CollectionKind } from "@private-stock/core";

import { db } from "../db.js";

/**
 * One person's place in one saved view or playlist (§14c "A bookmark").
 *
 * A row per person per collection, written only when somebody sets the bookmark by hand.
 * Browsing never writes here: the stored resume position that once took the site down (§20)
 * was a write per second of watching, and this is a write per deliberate click.
 */

export interface CollectionBookmarkRow {
    userId: string;
    kind: CollectionKind;
    collectionId: string;
    mediaId: string;
    /** The order it was set under, as JSON: `{ sort, direction }`, or `{ sort: "stored" }`. */
    sortJson: string;
    /** The item's value in that order, as JSON so a number stays a number. */
    sortKeyJson: string;
    position: number;
    total: number;
    setAt: string;
}

export const setBookmark = (row: Omit<CollectionBookmarkRow, "setAt">): void => {
    db.prepare(
        `INSERT INTO "CollectionBookmark"
             ("userId", "kind", "collectionId", "mediaId", "sortJson", "sortKeyJson",
              "position", "total", "setAt")
         VALUES (:userId, :kind, :collectionId, :mediaId, :sortJson, :sortKeyJson,
                 :position, :total, CURRENT_TIMESTAMP)
         ON CONFLICT ("userId", "kind", "collectionId") DO UPDATE SET
             "mediaId" = :mediaId, "sortJson" = :sortJson, "sortKeyJson" = :sortKeyJson,
             "position" = :position, "total" = :total, "setAt" = CURRENT_TIMESTAMP`
    ).run(row);
};

export const findBookmark = (
    userId: string,
    kind: CollectionKind,
    collectionId: string
): CollectionBookmarkRow | undefined =>
    db
        .prepare(
            `SELECT * FROM "CollectionBookmark"
              WHERE "userId" = ? AND "kind" = ? AND "collectionId" = ?`
        )
        .get(userId, kind, collectionId) as CollectionBookmarkRow | undefined;

export const clearBookmark = (userId: string, kind: CollectionKind, collectionId: string): void => {
    db.prepare(
        `DELETE FROM "CollectionBookmark"
          WHERE "userId" = ? AND "kind" = ? AND "collectionId" = ?`
    ).run(userId, kind, collectionId);
};

/** This person's bookmarks in collections of one kind, for a list of them. */
export const bookmarksFor = (
    userId: string,
    kind: CollectionKind
): Map<string, CollectionBookmarkRow> =>
    new Map(
        (
            db
                .prepare(`SELECT * FROM "CollectionBookmark" WHERE "userId" = ? AND "kind" = ?`)
                .all(userId, kind) as CollectionBookmarkRow[]
        ).map((row) => [row.collectionId, row])
    );

/**
 * Forget everybody's bookmark in one collection, when it is deleted.
 *
 * Nothing else would ever remove the rows, for `clearPinsFor`'s reason.
 */
export const clearBookmarksFor = (kind: CollectionKind, collectionId: string): void => {
    db.prepare(`DELETE FROM "CollectionBookmark" WHERE "kind" = ? AND "collectionId" = ?`).run(
        kind,
        collectionId
    );
};
