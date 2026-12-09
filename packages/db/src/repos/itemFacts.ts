import type { NameOrigin } from "@private-stock/core";

/**
 * Facts about an item `m` that more than one statement asks, as SQL, so a figure on Insights and
 * the Library set it opens are the same question (§14i: "a figure and the set it opens agree").
 */

/**
 * When an item's file was saved: the earliest modified time of its original files, in epoch
 * milliseconds (`MediaFile.mtime`). Companions -- subtitles and the like -- are left out, being
 * saved on their own schedule.
 *
 * What "when it came into the library" means here, rather than `Media.addedAt`: the first scan
 * catalogued nearly everything in one month (2026-09), so the date added describes the scan,
 * not the library. A file's own date survives that. It moves if the file is re-saved or copied
 * without its times, which the production library shows no sign of in bulk.
 */
export const SAVED_AT_MS = `(SELECT min(f."mtime") FROM "MediaFileLink" fl
                        JOIN "MediaFile" f ON f."id" = fl."fileId"
                       WHERE fl."mediaId" = m."id" AND fl."role" = 'original')`;

/**
 * How the item's first performer tag the person can see -- the library's, or their own -- was
 * found, by when it was written; NULL for an item with none. `user` names the parameter holding
 * the person's id.
 *
 * First rather than any: an item has one answer to "how did it get its name", so the shares on
 * "Where names come from" add up.
 *
 * By what found the name, not by who wrote the row. `MediaTag.source` is `user` for every tag a
 * person's press wrote -- and most presses are a person agreeing with a suggestion: a face match
 * confirmed (its batch is a `FaceDecision`'s), a name read on screen confirmed (an
 * `OcrTagMatch`'s). Counted as `user`, those made "Tagged by you" 65% of the production library
 * when about a third was typed. They count for what found them, as `faceConfirmed` and
 * `onScreenConfirmed`; `hand` is what was typed on an item or applied in bulk. Face groups named
 * before the decision log (2026-10-10) carry no link and stay `hand` -- a few dozen.
 */
export const firstPerformerFinding = (user: string): string =>
    `(SELECT CASE fmt."source"
                 WHEN 'user' THEN CASE
                     WHEN fmt."batchId" IS NULL THEN 'hand'
                     WHEN EXISTS (SELECT 1 FROM "FaceDecision" fd
                                   WHERE fd."tagBatchId" = fmt."batchId") THEN 'faceConfirmed'
                     WHEN EXISTS (SELECT 1 FROM "OcrTagMatch" om
                                   WHERE om."batchId" = fmt."batchId") THEN 'onScreenConfirmed'
                     ELSE 'hand' END
                 WHEN 'ai' THEN 'face'
                 WHEN 'ocr' THEN 'onScreen'
                 WHEN 'filename' THEN 'filename'
                 -- A scraper's tag is a name in the metadata.
                 WHEN 'scraper' THEN 'filename'
             END
        FROM "MediaTag" fmt
        JOIN "Tag" ft ON ft."id" = fmt."tagId" AND ft."kind" = 'performer'
       WHERE fmt."mediaId" = m."id" AND (fmt."userId" IS NULL OR fmt."userId" = :${user})
       ORDER BY fmt."createdAt", fmt."id" LIMIT 1)`;

/**
 * The item's `NameOrigin` as SQL, or NULL for one with no performer: a confirmed suggestion
 * counts for what suggested it.
 */
const nameOriginSql = (user: string): string =>
    `replace(${firstPerformerFinding(user)}, 'Confirmed', '')`;

/**
 * No performer the person can see, while the item's own text names one it was not refused for:
 * the videos Find untagged is for (§5b), counted as a whole rather than per performer.
 */
export const namedOnlySql = (user: string): string =>
    `(NOT EXISTS (SELECT 1 FROM "MediaTag" nmt
                    JOIN "Tag" nt ON nt."id" = nmt."tagId" AND nt."kind" = 'performer'
                   WHERE nmt."mediaId" = m."id"
                     AND (nmt."userId" IS NULL OR nmt."userId" = :${user}))
      AND EXISTS (SELECT 1 FROM "MediaMention" mm
                    JOIN "Tag" mt ON mt."id" = mm."tagId" AND mt."kind" = 'performer'
                   WHERE mm."mediaId" = m."id"
                     AND NOT EXISTS (SELECT 1 FROM "ItemRefusal" r
                                      WHERE r."tagId" = mm."tagId" AND r."mediaId" = m."id")))`;

/** A Library rule's condition: the item has this origin. */
export const nameOriginRuleSql = (origin: NameOrigin, user: string): string =>
    origin === "namedOnly" ? namedOnlySql(user) : `${nameOriginSql(user)} = '${origin}'`;
