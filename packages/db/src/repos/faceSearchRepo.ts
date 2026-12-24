import { randomUUID } from "node:crypto";

import type { FaceSearchState } from "@private-stock/core";

import { db } from "../db.js";

/**
 * "Who is this?" (§5f): a search of the library's faces from the frame somebody had on screen.
 *
 * Run by the `faceSearch` job, one an item, which runs every search of that item waiting before it
 * finishes — so a second press while it runs is picked up rather than refused by the queue's
 * uniqueness, as the OCR bench's trials are.
 */

export interface FaceSearchRow {
    id: string;
    /** Null for a picture somebody uploaded (§14k "Utilities"): it belongs to no item. */
    mediaId: string | null;
    atMs: number;
    state: FaceSearchState;
    resultJson: string | null;
    error: string | null;
    /** Searched from these stored faces of a person, not a frame (§5f "Elsewhere"): JSON. */
    fromFacesJson: string | null;
    requestedByUserId: string | null;
}

const SELECT_COLUMNS = `"id", "mediaId", "atMs", "state", "resultJson", "error", "fromFacesJson",
    "requestedByUserId"`;

/** Somebody is waiting with the item open, as at the OCR bench (§7c). */
const SEARCH_PRIORITY = 20;

/** The item's job, unless one is already waiting or running: that one runs this search too. */
const enqueue = (mediaId: string, userId: string): void => {
    db.prepare(
        `INSERT INTO "Job"
             ("id", "kind", "mediaId", "fileId", "priority", "requestedByUserId", "mediaAddedAt",
              "updatedAt")
         SELECT ?, 'faceSearch', m."id", fl."fileId", ?, ?, m."addedAt", CURRENT_TIMESTAMP
           FROM "Media" m
           JOIN "MediaFileLink" fl ON fl."mediaId" = m."id" AND fl."role" = 'original'
          WHERE m."id" = ?
         ON CONFLICT DO NOTHING`
    ).run(randomUUID(), SEARCH_PRIORITY, userId, mediaId);
};

/**
 * The one job, with no item, that runs every uploaded picture's search waiting -- the queue holds
 * one pending job per kind, item and file, so a second upload while it runs is picked up by it.
 */
const enqueueUploads = (userId: string): void => {
    db.prepare(
        `INSERT INTO "Job" ("id", "kind", "priority", "requestedByUserId", "updatedAt")
         VALUES (?, 'faceSearch', ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT DO NOTHING`
    ).run(randomUUID(), SEARCH_PRIORITY, userId);
};

const DROP_OLD = `DELETE FROM "FaceSearch" WHERE "requestedAt" < datetime('now', '-1 day')`;

/**
 * Ask who is in a picture somebody uploaded (§14k "Utilities"); `id` is chosen by the caller,
 * which has already written the picture where `faceUploadRelPath(id)` says. Kept a day, as a
 * frame's search is.
 */
export const startUpload = (id: string, userId: string): void => {
    db.transaction(() => {
        db.prepare(DROP_OLD).run();
        db.prepare(
            `INSERT INTO "FaceSearch" ("id", "mediaId", "atMs", "requestedByUserId")
             VALUES (?, NULL, 0, ?)`
        ).run(id, userId);
        enqueueUploads(userId);
    })();
};

/** How many of this person's uploaded searches are still waiting or being read. */
export const uploadsWaiting = (userId: string): number =>
    (
        db
            .prepare(
                `SELECT count(*) AS n FROM "FaceSearch"
                  WHERE "mediaId" IS NULL AND "requestedByUserId" = ?
                    AND "state" IN ('pending', 'running')`
            )
            .get(userId) as { n: number }
    ).n;

/** Every uploaded search's id still kept: the pictures that may still be waiting on disk. */
export const uploadIds = (): string[] =>
    (
        db.prepare(`SELECT "id" FROM "FaceSearch" WHERE "mediaId" IS NULL`).all() as {
            id: string;
        }[]
    ).map((row) => row.id);

/**
 * Ask who is at `atMs` in the item — or, given `fromFaces`, where else the person those stored
 * faces are is seen (§5f "Elsewhere"); returns the search's id. Searches are kept a day — long enough
 * to come back to from an item one found — and the old ones go as new ones come.
 */
export const start = (
    mediaId: string,
    atMs: number,
    userId: string,
    fromFaces: readonly { mediaId: string; vectorIndex: number }[] | null = null
): string => {
    const id = randomUUID();

    db.transaction(() => {
        db.prepare(DROP_OLD).run();
        db.prepare(
            `INSERT INTO "FaceSearch" ("id", "mediaId", "atMs", "requestedByUserId", "fromFacesJson")
             VALUES (?, ?, ?, ?, ?)`
        ).run(id, mediaId, atMs, userId, fromFaces ? JSON.stringify(fromFaces) : null);
        enqueue(mediaId, userId);
    })();

    return id;
};

/** Whether a search is still kept: what its frame on disk waits on. */
export const exists = (id: string): boolean =>
    db.prepare(`SELECT 1 FROM "FaceSearch" WHERE "id" = ?`).get(id) !== undefined;

export const find = (id: string): FaceSearchRow | undefined =>
    db.prepare(`SELECT ${SELECT_COLUMNS} FROM "FaceSearch" WHERE "id" = ?`).get(id) as
        FaceSearchRow | undefined;

/**
 * A search still waiting with no job to run it: asked for in the moment between its item's job
 * finding nothing more to do and leaving the queue. Queued again; a no-op while a job waits.
 */
export const requeueIfStranded = (row: FaceSearchRow, userId: string): void => {
    if (row.state === "pending") {
        if (row.mediaId === null) enqueueUploads(userId);
        else enqueue(row.mediaId, userId);
    }
};

/**
 * Searches left running by a worker that stopped mid-way, waiting again. Only one job an item runs
 * at a time — the queue's uniqueness covers a claimed job — so at its start nothing else has them.
 * Null is the uploaded pictures', which their one item-less job runs.
 */
export const resumeInterrupted = (mediaId: string | null): void => {
    db.prepare(
        `UPDATE "FaceSearch" SET "state" = 'pending'
          WHERE "mediaId" IS ? AND "state" = 'running'`
    ).run(mediaId);
};

/**
 * The next of this item's searches waiting, the longest waiting first; for null, the next
 * uploaded picture's.
 */
export const nextPending = (mediaId: string | null): FaceSearchRow | undefined =>
    db
        .prepare(
            `SELECT ${SELECT_COLUMNS} FROM "FaceSearch"
              WHERE "mediaId" IS ? AND "state" = 'pending'
              ORDER BY "requestedAt", rowid`
        )
        .get(mediaId) as FaceSearchRow | undefined;

/** False when it is no longer waiting, so the caller moves on rather than running it twice. */
export const markRunning = (id: string): boolean =>
    db
        .prepare(
            `UPDATE "FaceSearch" SET "state" = 'running' WHERE "id" = ? AND "state" = 'pending'`
        )
        .run(id).changes > 0;

export const complete = (id: string, resultJson: string): void => {
    db.prepare(
        `UPDATE "FaceSearch"
            SET "state" = 'done', "resultJson" = ?, "finishedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ? AND "state" = 'running'`
    ).run(resultJson, id);
};

export const fail = (id: string, error: string): void => {
    db.prepare(
        `UPDATE "FaceSearch"
            SET "state" = 'failed', "error" = ?, "finishedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ? AND "state" = 'running'`
    ).run(error.slice(0, 500), id);
};
