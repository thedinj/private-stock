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
 * The source of the item's first performer tag the person can see -- the library's, or their
 * own -- by when it was written; NULL for an item with none. `user` names the parameter
 * holding the person's id.
 *
 * First rather than any: an item has one answer to "how did it get its name", so the shares on
 * "Where names come from" add up. A face match somebody later agreed with keeps `ai` on its row,
 * and counts for the face -- which is the question the chart asks.
 */
export const firstPerformerSource = (user: string): string =>
    `(SELECT fmt."source" FROM "MediaTag" fmt
        JOIN "Tag" ft ON ft."id" = fmt."tagId" AND ft."kind" = 'performer'
       WHERE fmt."mediaId" = m."id" AND (fmt."userId" IS NULL OR fmt."userId" = :${user})
       ORDER BY fmt."createdAt", fmt."id" LIMIT 1)`;

/** `MediaTag.source` values behind each origin. A scraper's tag is a name in the metadata. */
const ORIGIN_SOURCES: Record<Exclude<NameOrigin, "namedOnly">, string> = {
    hand: `'user'`,
    face: `'ai'`,
    onScreen: `'ocr'`,
    filename: `'filename', 'scraper'`,
};

/** The item's `NameOrigin` as SQL, or NULL for one with a performer from none of them. */
export const nameOriginSql = (user: string): string => {
    const whens = Object.entries(ORIGIN_SOURCES).flatMap(([origin, sources]) =>
        sources.split(", ").map((source) => `WHEN ${source} THEN '${origin}'`)
    );

    return `CASE ${firstPerformerSource(user)} ${whens.join(" ")} END`;
};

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
    origin === "namedOnly"
        ? namedOnlySql(user)
        : `${firstPerformerSource(user)} IN (${ORIGIN_SOURCES[origin]})`;
