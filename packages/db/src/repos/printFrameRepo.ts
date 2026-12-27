import type { PrintFrameKind } from "@private-stock/core";

import { db } from "../db.js";
import { MEDIA_VISIBLE, VISIBLE_TO_VIEWER, viewerParams, type TagViewer } from "./tagRepo.js";
import type { Shuffle } from "./tagPrintRepo.js";

/**
 * Frames read ahead for tags' pages (§6 "Prints are read ahead"). The `tagPrints` job writes them;
 * the pages draw from them. A row says only that a moment's frame is on disk: whose face it is and
 * who may see the item are asked of `Face` and `Media` every time.
 */

export interface PrintFrameKey {
    mediaId: string;
    kind: PrintFrameKind;
    foundAtMs: number;
}

export interface PrintFrameInput extends PrintFrameKey {
    atMs: number;
    /** Null for a moment that could not be read. */
    relPath: string | null;
    size: number;
    mtime: number;
}

export const upsert = (input: PrintFrameInput): void => {
    db.prepare(
        `INSERT INTO "PrintFrame" ("mediaId", "kind", "foundAtMs", "atMs", "relPath", "size", "mtime")
         VALUES (@mediaId, @kind, @foundAtMs, @atMs, @relPath, @size, @mtime)
         ON CONFLICT ("mediaId", "kind", "foundAtMs") DO UPDATE SET
             "atMs" = excluded."atMs", "relPath" = excluded."relPath", "size" = excluded."size",
             "mtime" = excluded."mtime", "generatedAt" = CURRENT_TIMESTAMP`
    ).run(input);
};

export const remove = ({ mediaId, kind, foundAtMs }: PrintFrameKey): void => {
    db.prepare(
        `DELETE FROM "PrintFrame" WHERE "mediaId" = ? AND "kind" = ? AND "foundAtMs" = ?`
    ).run(mediaId, kind, foundAtMs);
};

/**
 * Frames nothing asks for any more: the original was replaced, nobody's confirmed face or clip is
 * at the moment, or it could not be read a month ago and may be tried again.
 */
export const stale = (): (PrintFrameKey & { relPath: string | null })[] =>
    db
        .prepare(
            `SELECT p."mediaId", p."kind", p."foundAtMs", p."relPath"
               FROM "PrintFrame" p
              WHERE NOT EXISTS (SELECT 1 FROM "MediaFileLink" fl
                                  JOIN "MediaFile" f ON f."id" = fl."fileId"
                                 WHERE fl."mediaId" = p."mediaId" AND fl."role" = 'original'
                                   AND f."size" = p."size" AND f."mtime" = p."mtime")
                 OR (p."kind" = 'face' AND NOT EXISTS (
                        SELECT 1 FROM "Face" f WHERE f."mediaId" = p."mediaId"
                           AND f."atMs" = p."foundAtMs" AND f."tagId" IS NOT NULL))
                 OR (p."kind" = 'clip' AND NOT EXISTS (
                        SELECT 1 FROM "Clip" c WHERE c."mediaId" = p."mediaId"
                           AND c."startMs" = p."foundAtMs"))
                 OR (p."relPath" IS NULL AND p."generatedAt" < datetime('now', '-30 days'))`
        )
        .all() as (PrintFrameKey & { relPath: string | null })[];

/** A moment to read, with its original as it is now. */
export interface PrintMoment {
    mediaId: string;
    atMs: number;
    fileId: string;
    size: number;
    mtime: number;
}

/** Clips' openings nobody has read yet, on items that are not in the trash. */
export const clipsOwed = (): PrintMoment[] =>
    db
        .prepare(
            `SELECT DISTINCT c."mediaId", c."startMs" AS "atMs", fl."fileId", f."size", f."mtime"
               FROM "Clip" c
               JOIN "Media" m ON m."id" = c."mediaId" AND m."listable" = 1 AND m."kind" = 'video'
               JOIN "MediaFileLink" fl ON fl."mediaId" = m."id" AND fl."role" = 'original'
               JOIN "MediaFile" f ON f."id" = fl."fileId"
              WHERE NOT EXISTS (SELECT 1 FROM "PrintFrame" p
                                 WHERE p."mediaId" = c."mediaId" AND p."kind" = 'clip'
                                   AND p."foundAtMs" = c."startMs")`
        )
        .all() as PrintMoment[];

/** Every performer somebody confirmed a face of. */
export const performersWithFaces = (): string[] =>
    db
        .prepare(
            `SELECT t."id" FROM "Tag" t
              WHERE t."kind" = 'performer'
                AND EXISTS (SELECT 1 FROM "Face" f WHERE f."tagId" = t."id")
              ORDER BY t."id"`
        )
        .pluck()
        .all() as string[];

export interface PoolFaceRow extends PrintMoment {
    durationMs: number | null;
    /** 1 when anybody hearted the item or gave it 4★ or more. */
    loved: 1 | 0;
    /** When its frame was read, in epoch ms; null while it has not been. */
    readyAt: number | null;
}

/**
 * A performer's confirmed faces worth printing, on videos that are not in the trash: one a moment,
 * without those that could not be read.
 */
export const facesFor = (tagId: string, minScore: number, minFace: number): PoolFaceRow[] =>
    db
        .prepare(
            `SELECT DISTINCT f."mediaId", f."atMs", fl."fileId", file."size", file."mtime",
                    m."durationMs",
                    EXISTS (SELECT 1 FROM "UserMedia" um WHERE um."mediaId" = m."id"
                               AND (um."favorite" IS NOT NULL OR um."rating" >= 4)) AS "loved",
                    CAST(strftime('%s', p."generatedAt") AS INTEGER) * 1000 AS "readyAt"
               FROM "Face" f
               JOIN "Media" m ON m."id" = f."mediaId" AND m."listable" = 1 AND m."kind" = 'video'
               JOIN "MediaFileLink" fl ON fl."mediaId" = m."id" AND fl."role" = 'original'
               JOIN "MediaFile" file ON file."id" = fl."fileId"
               LEFT JOIN "PrintFrame" p ON p."mediaId" = f."mediaId" AND p."kind" = 'face'
                                       AND p."foundAtMs" = f."atMs"
              WHERE f."tagId" = ? AND f."atMs" IS NOT NULL AND f."score" >= ? AND f."h" >= ?
                AND (p."mediaId" IS NULL OR p."relPath" IS NOT NULL)`
        )
        .all(tagId, minScore, minFace) as PoolFaceRow[];

/** The frames ready for these items, by the moment each was found at. */
export const readyFor = (
    mediaIds: readonly string[]
): { mediaId: string; kind: PrintFrameKind; foundAtMs: number; atMs: number }[] =>
    db
        .prepare(
            `SELECT "mediaId", "kind", "foundAtMs", "atMs" FROM "PrintFrame"
              WHERE "mediaId" IN (SELECT value FROM json_each(?)) AND "relPath" IS NOT NULL`
        )
        .all(JSON.stringify(mediaIds)) as {
        mediaId: string;
        kind: PrintFrameKind;
        foundAtMs: number;
        atMs: number;
    }[];

/** Items with a confirmed face of this performer's whose frame is ready, in the seed's order. */
export const readyItems = (
    tagId: string,
    viewer: TagViewer,
    shuffle: Shuffle,
    limit: number
): string[] =>
    db
        .prepare(
            `SELECT f."mediaId"
               FROM (SELECT DISTINCT face."mediaId" FROM "Face" face
                       JOIN "PrintFrame" p ON p."mediaId" = face."mediaId" AND p."kind" = 'face'
                                          AND p."foundAtMs" = face."atMs"
                                          AND p."relPath" IS NOT NULL
                      WHERE face."tagId" = :tagId) f
              CROSS JOIN ${MEDIA_VISIBLE} ON m."id" = f."mediaId" AND ${VISIBLE_TO_VIEWER}
              ORDER BY (m.rowid * :a + :b) % :prime
              LIMIT :limit`
        )
        .pluck()
        .all({ tagId, ...viewerParams(viewer), ...shuffle, limit }) as string[];

/** The file of the frame at this very moment, if it was read from the original as it is now. */
export const fileAt = (
    mediaId: string,
    atMs: number,
    original: { size: number; mtime: number }
): string | undefined =>
    db
        .prepare(
            `SELECT "relPath" FROM "PrintFrame"
              WHERE "mediaId" = ? AND "atMs" = ? AND "relPath" IS NOT NULL
                AND "size" = ? AND "mtime" = ? LIMIT 1`
        )
        .pluck()
        .get(mediaId, atMs, original.size, original.mtime) as string | undefined;
