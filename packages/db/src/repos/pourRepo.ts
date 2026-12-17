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
    /** The one idea it is on (`PourTheme`), or null for the mix. */
    theme: string | null;
    /** When it was poured, as an ISO instant. */
    pouredAt: string;
}

/** Keeps a pour. */
export const save = (
    id: string,
    userId: string,
    domain: string,
    itemsJson: string,
    theme: string | null
): void => {
    db.prepare(
        `INSERT INTO "Pour" ("id", "userId", "domain", "itemsJson", "theme") VALUES (?, ?, ?, ?, ?)`
    ).run(id, userId, domain, itemsJson, theme);
};

/** This viewer's pours in this room, newest first. A handful: `prune` keeps it so. */
export const list = (userId: string, domain: string): PourRow[] =>
    db
        .prepare(
            `SELECT "id", "itemsJson", "theme",
                    strftime('%Y-%m-%dT%H:%M:%SZ', "createdAt") AS "pouredAt"
               FROM "Pour" WHERE "userId" = ? AND "domain" = ?
              ORDER BY "createdAt" DESC, "rowid" DESC`
        )
        .all(userId, domain) as PourRow[];

/** Forgets one of this viewer's pours in this room. Whether there was one. */
export const remove = (id: string, userId: string, domain: string): boolean =>
    db
        .prepare(`DELETE FROM "Pour" WHERE "id" = ? AND "userId" = ? AND "domain" = ?`)
        .run(id, userId, domain).changes > 0;

/** Forgets all but the newest `keep` in this room. */
export const prune = (userId: string, domain: string, keep: number): void => {
    db.prepare(
        `DELETE FROM "Pour" WHERE "id" IN (
            SELECT "id" FROM "Pour" WHERE "userId" = ? AND "domain" = ?
             ORDER BY "createdAt" DESC, "rowid" DESC LIMIT -1 OFFSET ?)`
    ).run(userId, domain, keep);
};

/** A loved item, as every lens says it: hearted, or rated four and up (`LOVED_GROUP`). */
const LOVED = `(um."favorite" IS NOT NULL OR coalesce(um."rating", 0) >= 4)`;

/** The items a lens may pour from: listable videos in the viewer's libraries, not hidden. */
const POURABLE = `m."listable" = 1 AND m."kind" = 'video'
                    AND m."listRootId" IN (SELECT "value" FROM json_each(:roots))`;

/**
 * Tags of one kind this viewer loves and has not visited (§14j): at least two of their videos
 * hearted or rated four and up, none viewed in `days` days, and at least one never opened --
 * something of theirs still to pour. Performers for the performer lens, sources and plain tags
 * for theirs.
 *
 * Within the libraries the viewer can reach, counting public tags and the viewer's own. Hidden
 * items are left to the reads that deal from these tags, which apply it as every list does.
 */
export const lovedColdTags = (
    userId: string,
    rootIds: string[],
    days: number,
    kind: string
): string[] => {
    if (rootIds.length === 0) return [];

    return db
        .prepare(
            `SELECT t."id"
               FROM "Tag" t
               JOIN "MediaTag" mt ON mt."tagId" = t."id"
                    AND (mt."userId" IS NULL OR mt."userId" = :userId)
               JOIN "Media" m ON m."id" = mt."mediaId" AND ${POURABLE}
               LEFT JOIN "UserMedia" um ON um."mediaId" = m."id" AND um."userId" = :userId
              WHERE t."kind" = :kind
              GROUP BY t."id"
             HAVING sum(${LOVED}) >= 2
                AND coalesce(max(um."lastViewedAt"), '') < datetime('now', '-' || :days || ' days')
                AND sum(${NEVER_OPENED}) > 0
              ORDER BY t."id"`
        )
        .pluck()
        .all({ userId, roots: JSON.stringify(rootIds), days, kind }) as string[];
};

/**
 * Performers with at least two loved videos and at least `minVideos` in all: who a vertical can be
 * poured from (§14j "A theme").
 */
export const lovedPerformers = (userId: string, rootIds: string[], minVideos: number): string[] => {
    if (rootIds.length === 0) return [];

    return db
        .prepare(
            `SELECT t."id"
               FROM "Tag" t
               JOIN "MediaTag" mt ON mt."tagId" = t."id"
                    AND (mt."userId" IS NULL OR mt."userId" = :userId)
               JOIN "Media" m ON m."id" = mt."mediaId" AND ${POURABLE}
               LEFT JOIN "UserMedia" um ON um."mediaId" = m."id" AND um."userId" = :userId
              WHERE t."kind" = 'performer' AND um."hidden" IS NULL
              GROUP BY t."id"
             HAVING sum(${LOVED}) >= 2 AND count(DISTINCT m."id") >= :minVideos
              ORDER BY t."id"`
        )
        .pluck()
        .all({ userId, roots: JSON.stringify(rootIds), minVideos }) as string[];
};

/**
 * Performers loved lately (§14j "Lately loved"): one of their videos hearted, or rated four and
 * up, in the last `days` days, and another of theirs to pour.
 */
export const latelyLovedPerformers = (
    userId: string,
    rootIds: string[],
    days: number
): string[] => {
    if (rootIds.length === 0) return [];

    return db
        .prepare(
            `SELECT t."id"
               FROM "Tag" t
               JOIN "MediaTag" mt ON mt."tagId" = t."id"
                    AND (mt."userId" IS NULL OR mt."userId" = :userId)
               JOIN "Media" m ON m."id" = mt."mediaId" AND ${POURABLE}
               LEFT JOIN "UserMedia" um ON um."mediaId" = m."id" AND um."userId" = :userId
              WHERE t."kind" = 'performer'
              GROUP BY t."id"
             HAVING sum(um."favoritedAt" >= datetime('now', '-' || :days || ' days')
                        OR (coalesce(um."rating", 0) >= 4
                            AND um."ratedAt" >= datetime('now', '-' || :days || ' days'))) > 0
                AND count(DISTINCT m."id") >= 2
              ORDER BY t."id"`
        )
        .pluck()
        .all({ userId, roots: JSON.stringify(rootIds), days }) as string[];
};

/** A pairing (§14j): a loved performer and somebody they share videos with. */
export interface Pairing {
    lovedId: string;
    coStarId: string;
}

/**
 * Pairings (§14j "A pairing"): a performer with at least two loved videos, and another performer
 * who shares at least two videos with them and of whose own this viewer has opened at most one.
 * Not loved themselves -- the point is somebody barely seen.
 *
 * Every step `MATERIALIZED`, and driven from the loved performers' videos: written as one join of
 * `tagged` with itself, SQLite planned `tagged` inline and redid it inside the loop, and the query
 * took 85 seconds of an 86-second pour on the NAS (2026-12-17). Built once, the self-join finds its
 * partners by an automatic index on the video: 50 ms on a copy of the same data, same pairings.
 */
export const pairings = (userId: string, rootIds: string[]): Pairing[] => {
    if (rootIds.length === 0) return [];

    return db
        .prepare(
            `WITH "tagged" AS MATERIALIZED (
                SELECT mt."tagId", m."id" AS "mediaId", ${LOVED} AS "loved",
                       um."lastViewedAt" IS NOT NULL AS "opened"
                  FROM "MediaTag" mt
                  JOIN "Tag" t ON t."id" = mt."tagId" AND t."kind" = 'performer'
                  JOIN "Media" m ON m."id" = mt."mediaId" AND ${POURABLE}
                  LEFT JOIN "UserMedia" um ON um."mediaId" = m."id" AND um."userId" = :userId
                 WHERE (mt."userId" IS NULL OR mt."userId" = :userId) AND um."hidden" IS NULL
            ),
            "byTag" AS MATERIALIZED (
                SELECT "tagId", sum("loved") AS "loved", sum("opened") AS "opened"
                  FROM "tagged" GROUP BY "tagId"
            ),
            "lovedOn" AS MATERIALIZED (
                SELECT t."tagId", t."mediaId"
                  FROM "tagged" t
                  JOIN "byTag" la ON la."tagId" = t."tagId" AND la."loved" >= 2
            ),
            "seldom" AS MATERIALIZED (
                SELECT "tagId" FROM "byTag" WHERE "loved" < 2 AND "opened" <= 1
            )
            SELECT a."tagId" AS "lovedId", b."tagId" AS "coStarId"
              FROM "lovedOn" a
              JOIN "tagged" b ON b."mediaId" = a."mediaId" AND b."tagId" <> a."tagId"
             WHERE b."tagId" IN (SELECT "tagId" FROM "seldom")
             GROUP BY a."tagId", b."tagId"
            HAVING count(*) >= 2
             ORDER BY a."tagId", b."tagId"`
        )
        .all({ userId, roots: JSON.stringify(rootIds) }) as Pairing[];
};

/**
 * Videos tagged in the last `days` days by what the library found for itself -- a face, a name read
 * on screen or in the filename (`MediaTag.foundBy`) -- newest first (§14j "Newly named").
 */
export const newlyNamedIds = (
    userId: string,
    rootIds: string[],
    days: number,
    limit: number
): string[] => {
    if (rootIds.length === 0) return [];

    return db
        .prepare(
            `SELECT m."id"
               FROM "MediaTag" mt
               JOIN "Media" m ON m."id" = mt."mediaId" AND ${POURABLE}
               LEFT JOIN "UserMedia" um ON um."mediaId" = m."id" AND um."userId" = :userId
              WHERE mt."foundBy" IS NOT NULL
                AND mt."createdAt" >= datetime('now', '-' || :days || ' days')
                AND (mt."userId" IS NULL OR mt."userId" = :userId)
                AND um."hidden" IS NULL
              GROUP BY m."id"
              ORDER BY max(mt."createdAt") DESC, m."id"
              LIMIT :limit`
        )
        .pluck()
        .all({ userId, roots: JSON.stringify(rootIds), days, limit }) as string[];
};

/** One stranger (§5f "New people") and the videos they are in. */
export interface Stranger {
    newPersonId: string;
    mediaIds: string[];
}

/**
 * The strangers seen in at least `minItems` of the viewer's videos, each with those videos
 * (§14j "A stranger"). A gathering's id is remade when the faces change, which is fine for a
 * pour: it is kept with the entries only to name the section.
 */
export const strangers = (userId: string, rootIds: string[], minItems: number): Stranger[] => {
    if (rootIds.length === 0) return [];

    const rows = db
        .prepare(
            `SELECT fa."newPersonId", json_group_array(DISTINCT m."id") AS "mediaIds"
               FROM "FaceAppearance" fa
               JOIN "Media" m ON m."id" = fa."mediaId" AND ${POURABLE}
               LEFT JOIN "UserMedia" um ON um."mediaId" = m."id" AND um."userId" = :userId
              WHERE fa."newPersonId" IS NOT NULL AND um."hidden" IS NULL
              GROUP BY fa."newPersonId"
             HAVING count(DISTINCT m."id") >= :minItems
              ORDER BY fa."newPersonId"`
        )
        .all({ userId, roots: JSON.stringify(rootIds), minItems }) as {
        newPersonId: string;
        mediaIds: string;
    }[];

    return rows.map((row) => ({
        newPersonId: row.newPersonId,
        mediaIds: (JSON.parse(row.mediaIds) as string[]).sort(),
    }));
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
