import type { UserOverlay } from "@private-stock/core";

import { db } from "../db.js";

/**
 * The per-user overlay (§6).
 *
 * Every function takes `userId` explicitly. Rows are created on demand — a user who has
 * never touched an item simply has no row, which is why the library query LEFT JOINs.
 */

/**
 * Whether the viewer has watched the item, as a condition on their `UserMedia` row `um` (§14b).
 *
 * Thirty seconds of playback **or a rating**, and both land in `watchedAt`: the player sets it,
 * and so does `setRating` when it is empty -- nobody judges what they have not seen. Until
 * 2026-12-01 the rating was read beside the column instead, which left every item rated without
 * playing it watched but with no date; the `designation_dates` migration stamped those. Every
 * rating goes through `setRating` or `writeOverlay` (a merge, whose rated sides already carry a
 * date), so nothing else has to remember to. Not a favourite: a heart is toggled far more lightly
 * than a rating is cleared, and an item that went unwatched when its heart came off would read as
 * a bug.
 *
 * False for a missing row -- the column is NULL through a LEFT JOIN -- so it is safe on the grid's
 * optional join. Kept as the one test of "watched" anywhere, so the rule can move again in one
 * place; `watchedRule.test.ts` fails on a bare `"watchedAt" IS [NOT] NULL` outside this file.
 */
export const WATCHED = `(um."watchedAt" IS NOT NULL)`;

/**
 * Never opened by the viewer (§14j): no view, no watched mark and no rating. An imported rating
 * counts as having seen it -- somebody judged it -- so the 2026-10-04 ratings stay out. True for a
 * missing row, like `NOT WATCHED`.
 */
export const NEVER_OPENED = `(um."lastViewedAt" IS NULL AND um."watchedAt" IS NULL AND um."rating" IS NULL)`;

/** Opened but not watched (§14j): a view or a taste was recorded, the watched mark was not. */
export const STARTED = `(um."lastViewedAt" IS NOT NULL AND um."watchedAt" IS NULL)`;

const ensureRow = (userId: string, mediaId: string): void => {
    db.prepare(
        `INSERT INTO "UserMedia" ("userId", "mediaId", "updatedAt")
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT("userId", "mediaId") DO NOTHING`
    ).run(userId, mediaId);
};

/**
 * Rates an item, or takes the rating back (null).
 *
 * `ratedAt` is the date of the rating that stands: a different rating moves it, the same one
 * again leaves it, and clearing clears it. A rating also stamps `watchedAt` when it is empty
 * (`WATCHED`), with the same moment -- which is how taking it back knows the mark was the
 * rating's: `watchedAt = ratedAt` goes with it, so a rating given by mistake on something never
 * played leaves it unwatched again, and one given after playing leaves the playback's date.
 */
export const setRating = (userId: string, mediaId: string, rating: number | null): void => {
    ensureRow(userId, mediaId);
    db.prepare(
        `UPDATE "UserMedia"
            SET "watchedAt" = CASE
                    WHEN :rating IS NOT NULL THEN coalesce("watchedAt", CURRENT_TIMESTAMP)
                    WHEN "watchedAt" = "ratedAt" THEN NULL
                    ELSE "watchedAt"
                END,
                "ratedAt" = CASE
                    WHEN :rating IS NULL THEN NULL
                    WHEN "rating" IS :rating THEN "ratedAt"
                    ELSE CURRENT_TIMESTAMP
                END,
                "rating" = :rating,
                "updatedAt" = CURRENT_TIMESTAMP
          WHERE "userId" = :userId AND "mediaId" = :mediaId`
    ).run({ rating, userId, mediaId });
};

/** Hearts an item or takes the heart off; `favoritedAt` is when the heart that stands went on. */
// Booleans are 1 or NULL, never 0 — the partial indexes depend on it.
export const setFavorite = (userId: string, mediaId: string, favorite: boolean): void => {
    ensureRow(userId, mediaId);
    db.prepare(
        `UPDATE "UserMedia"
            SET "favoritedAt" = CASE
                    WHEN :favorite IS NULL THEN NULL
                    ELSE coalesce("favoritedAt", CURRENT_TIMESTAMP)
                END,
                "favorite" = :favorite,
                "updatedAt" = CURRENT_TIMESTAMP
          WHERE "userId" = :userId AND "mediaId" = :mediaId`
    ).run({ favorite: favorite ? 1 : null, userId, mediaId });
};

export const setHidden = (userId: string, mediaId: string, hidden: boolean): void => {
    ensureRow(userId, mediaId);
    db.prepare(
        `UPDATE "UserMedia" SET "hidden" = ?, "updatedAt" = CURRENT_TIMESTAMP
          WHERE "userId" = ? AND "mediaId" = ?`
    ).run(hidden ? 1 : null, userId, mediaId);
};

/**
 * Says explicitly whether this viewer has watched the item (§14b).
 *
 * The manual half of the rule, and the reason `watchedAt` is a stored column rather than
 * something derived from `viewCount`: that is free, and it cannot be corrected. Being unable to say "yes, I have seen this" is the failure that
 * matters, and it is the one a derivation cannot fix.
 *
 * Clearing it does not unwatch a rated item: the mark goes back to the rating's date, since a
 * rating is a judgement made on purpose rather than a guess to correct.
 */
const UNWATCHED_UNLESS_RATED = `CASE WHEN "rating" IS NOT NULL THEN "ratedAt" END`;

export const setWatched = (userId: string, mediaId: string, watched: boolean): void => {
    ensureRow(userId, mediaId);
    db.prepare(
        `UPDATE "UserMedia"
            SET "watchedAt" = ${watched ? "CURRENT_TIMESTAMP" : UNWATCHED_UNLESS_RATED},
                "updatedAt" = CURRENT_TIMESTAMP
          WHERE "userId" = ? AND "mediaId" = ?`
    ).run(userId, mediaId);
};

/**
 * The automatic half: thirty seconds of playback have gone by, in total (§14b).
 *
 * **Only ever sets, and only when unset.** Two things follow from that, both wanted. A
 * rewatch cannot clear the mark, which is what "it survives a rewatch" means; and the
 * timestamp keeps saying when you *first* finished with the item rather than sliding
 * forward every time it is replayed, so "watched recently" stays a question about your
 * history rather than about the last time the file was opened.
 *
 * Idempotent, which matters because the caller is a player that may announce the same
 * threshold more than once across a reload or a second tab.
 */
export const markWatched = (userId: string, mediaId: string): void => {
    ensureRow(userId, mediaId);
    db.prepare(
        `UPDATE "UserMedia"
            SET "watchedAt" = CURRENT_TIMESTAMP, "updatedAt" = CURRENT_TIMESTAMP
          WHERE "userId" = ? AND "mediaId" = ? AND "watchedAt" IS NULL`
    ).run(userId, mediaId);
};

/**
 * A view that counted: the watched threshold reached, or the item played to its end (§14b).
 *
 * Moves `lastViewedAt`, which is what "Recently viewed" orders by, and counts a view once per
 * play when `finished`. A glance that reached neither records nothing — "opened at all" was
 * rejected as a meaning for watched, and it is no better as a meaning for viewed.
 */
export const recordView = (userId: string, mediaId: string, finished: boolean): void => {
    ensureRow(userId, mediaId);
    db.prepare(
        `UPDATE "UserMedia"
            SET "lastViewedAt" = CURRENT_TIMESTAMP,
                "viewCount" = "viewCount" + ?,
                "updatedAt" = CURRENT_TIMESTAMP
          WHERE "userId" = ? AND "mediaId" = ?`
    ).run(finished ? 1 : 0, userId, mediaId);
};

/**
 * This viewer's private note on an item (§6, §14b).
 *
 * Empty is stored as NULL, for the same reason a boolean is 1 or NULL: "" and "no note" are
 * one state, and keeping two spellings of it would mean every reader had to check for both.
 * So clearing the box and never having written in it leave the same row behind, and deleting
 * a note needs no second endpoint.
 *
 * Trimmed here rather than at the route, next to the rule it enforces. The column's CHECK is
 * on the stored length, so trimming after validation is what makes "2000 characters and a
 * trailing newline" a note rather than a rejection.
 *
 * Nothing in the search index reads this. One shared FTS document cannot carry per-user text
 * without leaking it into another viewer's results (§5c), which is why no per-user field is
 * indexed and why this one is not an exception.
 */
export const setNote = (userId: string, mediaId: string, note: string | null): void => {
    ensureRow(userId, mediaId);

    const trimmed = note?.trim();

    db.prepare(
        `UPDATE "UserMedia" SET "note" = ?, "updatedAt" = CURRENT_TIMESTAMP
          WHERE "userId" = ? AND "mediaId" = ?`
    ).run(trimmed ? trimmed : null, userId, mediaId);
};

export interface OverlayRow extends UserOverlay {
    userId: string;
}

/**
 * Every viewer's record of one item (§10c).
 *
 * **Every viewer, not the caller's own.** This feeds the merge that runs when a duplicate is
 * eliminated, and eliminating a copy is an administrator's action: reading only their own
 * overlay would quietly discard everybody else's ratings and notes on the way past, which is
 * the precise bug the merge exists to prevent. This is also why it takes no `userId` — the
 * only honest answer here is all of them.
 */
export const listOverlays = (mediaId: string): OverlayRow[] =>
    (
        db
            .prepare(
                `SELECT "userId", "rating", "ratedAt", "favorite", "favoritedAt", "hidden",
                        "viewCount", "lastViewedAt", "watchedAt", "note"
                   FROM "UserMedia" WHERE "mediaId" = ?`
            )
            .all(mediaId) as {
            userId: string;
            rating: number | null;
            ratedAt: string | null;
            favorite: number | null;
            favoritedAt: string | null;
            hidden: number | null;
            viewCount: number;
            lastViewedAt: string | null;
            watchedAt: string | null;
            note: string | null;
        }[]
    ).map((row) => ({ ...row, favorite: row.favorite === 1, hidden: row.hidden === 1 }));

/**
 * Writes a whole overlay at once, creating the row if the viewer had none.
 *
 * Field-by-field setters would be seven statements and seven chances to leave a half-merged
 * row behind, so the merge writes the record it computed rather than replaying the edits that
 * would have produced it. Booleans go back as 1 or NULL — the partial indexes depend on it.
 */
export const writeOverlay = (userId: string, mediaId: string, overlay: UserOverlay): void => {
    ensureRow(userId, mediaId);
    db.prepare(
        `UPDATE "UserMedia"
            SET "rating" = ?, "ratedAt" = ?, "favorite" = ?, "favoritedAt" = ?, "hidden" = ?,
                "viewCount" = ?, "lastViewedAt" = ?, "watchedAt" = ?, "note" = ?,
                "updatedAt" = CURRENT_TIMESTAMP
          WHERE "userId" = ? AND "mediaId" = ?`
    ).run(
        overlay.rating,
        overlay.ratedAt,
        overlay.favorite ? 1 : null,
        overlay.favoritedAt,
        overlay.hidden ? 1 : null,
        overlay.viewCount,
        overlay.lastViewedAt,
        overlay.watchedAt,
        overlay.note,
        userId,
        mediaId
    );
};
