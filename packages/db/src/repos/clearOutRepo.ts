import { randomUUID } from "node:crypto";

import { db } from "../db.js";
import { NEVER_OPENED } from "./userMediaRepo.js";

/**
 * Clearing out (§10j): the piles your verdicts make, a performer's items for the nuke, what you
 * spared, and the record of each send to the bin.
 *
 * Every read is of writable libraries only. A read-only library cannot be cleared, and a pile
 * that offered its items would offer something a send can only fail on.
 */

export interface PileSwitches {
    favPerformer: boolean;
    clips: boolean;
}

/** Cover columns, the library's rule: a chosen cover beats the generated one (mediaRepo). */
const COVER_JOINS = `
    LEFT JOIN "Artifact" chosen ON chosen."id" = m."coverArtifactId"
    LEFT JOIN "Artifact" generated ON generated."mediaId" = m."id"
                                  AND generated."kind" = 'cover' AND generated."ordinal" = 0
`;
const COVER_COLUMNS = `
    COALESCE(chosen."relPath", generated."relPath") AS "coverPath",
    COALESCE(chosen."generatedAt", generated."generatedAt") AS "coverGeneratedAt"
`;

/** Someone other than the viewer rated it 3★+ or favourited it. Not a switch (§10j). */
const OTHERS_KEEP = `EXISTS (SELECT 1 FROM "UserMedia" o
                    WHERE o."mediaId" = m."id" AND o."userId" <> @userId
                      AND (o."rating" >= 3 OR o."favorite" = 1))`;

/** You cut clips from it: the one thing in the library you made yourself. */
const HAS_CLIP = `EXISTS (SELECT 1 FROM "Clip" c WHERE c."mediaId" = m."id")`;

const SPARED = `EXISTS (SELECT 1 FROM "ClearOutSpare" s
                 WHERE s."userId" = @userId AND s."mediaId" = m."id")`;

/**
 * The pile before any switch: items you rated 2★ or lower and did not favourite, in a writable
 * library of the room, with what could keep each back. Driven from your own ratings, which the
 * rating index serves by viewer and value, so its cost is the pile's size and not the library's.
 */
const PILE_BASE = `
    WITH base AS (
        SELECT m."id", m."title", m."listRelPath" AS "relPath", m."kind",
               m."listSize" AS "bytes", um."rating",
               min(m."width", m."height") AS "shortSide", m."durationMs",
               m."coverArtifactId",
               EXISTS (SELECT 1 FROM "MediaTag" mt
                         JOIN "Tag" t ON t."id" = mt."tagId" AND t."kind" = 'performer'
                         JOIN "UserTag" ut ON ut."tagId" = mt."tagId" AND ut."userId" = @userId
                                          AND ut."favorite" = 1
                        WHERE mt."mediaId" = m."id" AND mt."userId" IS NULL) AS "favPerf",
               ${HAS_CLIP} AS "hasClip",
               ${OTHERS_KEEP} AS "others",
               ${SPARED} AS "spared"
          FROM "UserMedia" um
          JOIN "Media" m ON m."id" = um."mediaId" AND m."listable" = 1
          JOIN "MediaRoot" r ON r."id" = m."listRootId" AND r."writable" = 1
         WHERE um."userId" = @userId AND um."rating" <= 2 AND um."favorite" IS NULL
           AND (@pileRoots IS NULL
                OR m."listRootId" IN (SELECT value FROM json_each(@pileRoots)))
    )`;

/** What a send would take, as an expression over `base` (aliased by `p`, as `b.`, or not). */
const goes = (p = ""): string =>
    `(NOT ${p}"others" AND NOT ${p}"spared"
      AND NOT (@pileFavPerformer AND ${p}"favPerf") AND NOT (@pileClips AND ${p}"hasClip"))`;
const GOES = goes();

/**
 * The pile's own parameters, named so they cannot meet a caller's. `userId` is the viewer's,
 * which the Library's queries bind under the same name and meaning. Null roots is every
 * library, for a caller that limits the rooms itself.
 */
export const pileParams = (rootIds: string[] | null, switches: PileSwitches) => ({
    pileRoots: rootIds === null ? null : JSON.stringify(rootIds),
    pileFavPerformer: switches.favPerformer ? 1 : 0,
    pileClips: switches.clips ? 1 : 0,
});

const params = (userId: string, rootIds: string[], switches: PileSwitches) => ({
    userId,
    ...pileParams(rootIds, switches),
});

/**
 * The media ids a send would take now, as a subquery: the Library's "Clearing out" filter
 * (§10j), so the quick pass over the pile and the send that follows it cannot disagree. Binds
 * `userId` and `pileParams`.
 */
export const PILE_GOES_IDS = `(${PILE_BASE} SELECT "id" FROM base WHERE ${GOES})`;

export interface PileSummaryRow {
    goes: number;
    goesBytes: number;
    goesPhotos: number;
    keptFavPerformer: number;
    keptClips: number;
    keptOthers: number;
    spared: number;
}

export const pileSummary = (
    userId: string,
    rootIds: string[],
    switches: PileSwitches
): PileSummaryRow =>
    db
        .prepare(
            `${PILE_BASE}
             SELECT coalesce(sum(${GOES}), 0) AS "goes",
                    coalesce(sum(CASE WHEN ${GOES} THEN "bytes" END), 0) AS "goesBytes",
                    coalesce(sum(${GOES} AND "kind" = 'image'), 0) AS "goesPhotos",
                    coalesce(sum(NOT "others" AND NOT "spared" AND "favPerf"), 0)
                        AS "keptFavPerformer",
                    coalesce(sum(NOT "others" AND NOT "spared" AND "hasClip"), 0) AS "keptClips",
                    coalesce(sum("others"), 0) AS "keptOthers",
                    coalesce(sum("spared" AND NOT "others"), 0) AS "spared"
               FROM base`
        )
        .get(params(userId, rootIds, switches)) as PileSummaryRow;

export interface PileItemRow {
    id: string;
    title: string | null;
    relPath: string;
    kind: "image" | "video";
    bytes: number;
    rating: number;
    shortSide: number | null;
    durationMs: number | null;
    performer: string | null;
    spared: number;
    coverPath: string | null;
    coverGeneratedAt: string | null;
}

const PILE_ORDER = {
    size: `b."bytes" DESC, b."id"`,
    performer: `"performer" IS NULL, "performer" COLLATE NOCASE, b."bytes" DESC, b."id"`,
    resolution: `b."shortSide" IS NULL, b."shortSide", b."bytes" DESC, b."id"`,
} as const;

/**
 * One page of the pile: what goes, with what you spared left in its place among them so it can
 * be seen and taken back. Or, asked for, only what you spared.
 */
export const pilePage = (
    userId: string,
    rootIds: string[],
    switches: PileSwitches,
    options: { sort: keyof typeof PILE_ORDER; sparedOnly: boolean; limit: number; offset: number }
): PileItemRow[] =>
    db
        .prepare(
            `${PILE_BASE}
             SELECT b."id", b."title", b."relPath", b."kind", b."bytes", b."rating",
                    b."shortSide", b."durationMs", b."spared",
                    (SELECT min(t."name") FROM "MediaTag" mt
                       JOIN "Tag" t ON t."id" = mt."tagId" AND t."kind" = 'performer'
                      WHERE mt."mediaId" = b."id" AND mt."userId" IS NULL) AS "performer",
                    ${COVER_COLUMNS}
               FROM base b
               JOIN "Media" m ON m."id" = b."id"
               ${COVER_JOINS}
              WHERE ${
                  options.sparedOnly
                      ? `b."spared" AND NOT b."others"`
                      : `NOT b."others" AND (b."spared" OR ${goes("b.")})`
              }
              ORDER BY ${PILE_ORDER[options.sort]}
              LIMIT @limit OFFSET @offset`
        )
        .all({
            ...params(userId, rootIds, switches),
            limit: options.limit,
            offset: options.offset,
        }) as PileItemRow[];

/** The next batch a send takes, in id order after the cursor, planned from the pile as it is now. */
export const pileGoesAfter = (
    userId: string,
    rootIds: string[],
    switches: PileSwitches,
    cursor: string | null,
    limit: number
): { id: string; bytes: number }[] =>
    db
        .prepare(
            `${PILE_BASE}
             SELECT "id", "bytes" FROM base
              WHERE ${GOES} AND "id" > @cursor
              ORDER BY "id"
              LIMIT @limit`
        )
        .all({ ...params(userId, rootIds, switches), cursor: cursor ?? "", limit }) as {
        id: string;
        bytes: number;
    }[];

/**
 * Unrated videos under 480 on the short side: the pile for the tasting (§10j). Every library of
 * the room, writable or not, because judging changes nothing on disk.
 */
export const lowResUnrated = (
    userId: string,
    rootIds: string[]
): { count: number; bytes: number } =>
    db
        .prepare(
            `SELECT count(*) AS "count", coalesce(sum(m."listSize"), 0) AS "bytes"
               FROM "Media" m
               LEFT JOIN "UserMedia" um ON um."mediaId" = m."id" AND um."userId" = ?
              WHERE m."listable" = 1 AND m."kind" = 'video'
                AND min(m."width", m."height") < 480
                AND m."listRootId" IN (SELECT value FROM json_each(?))
                AND um."rating" IS NULL`
        )
        .get(userId, JSON.stringify(rootIds)) as { count: number; bytes: number };

export interface NukeItemRow {
    id: string;
    title: string | null;
    relPath: string;
    kind: "image" | "video";
    bytes: number;
    rating: number | null;
    favorite: number | null;
    seen: number;
    shared: number;
    othersKeep: number;
    hasClip: number;
    spared: number;
    coverPath: string | null;
    coverGeneratedAt: string | null;
}

/**
 * Every item a performer is on, in a writable library of the room, with what the nuke decides
 * by (§10j). "shared" is a second public performer on it.
 */
export const performerItems = (tagId: string, userId: string, rootIds: string[]): NukeItemRow[] =>
    db
        .prepare(
            `SELECT m."id", m."title", m."listRelPath" AS "relPath", m."kind",
                    m."listSize" AS "bytes", um."rating", um."favorite",
                    NOT ${NEVER_OPENED} AS "seen",
                    EXISTS (SELECT 1 FROM "MediaTag" other
                              JOIN "Tag" t ON t."id" = other."tagId" AND t."kind" = 'performer'
                             WHERE other."mediaId" = m."id" AND other."userId" IS NULL
                               AND other."tagId" <> mt."tagId") AS "shared",
                    ${OTHERS_KEEP} AS "othersKeep",
                    ${HAS_CLIP} AS "hasClip",
                    ${SPARED} AS "spared",
                    ${COVER_COLUMNS}
               FROM "MediaTag" mt
               JOIN "Media" m ON m."id" = mt."mediaId" AND m."listable" = 1
               JOIN "MediaRoot" r ON r."id" = m."listRootId" AND r."writable" = 1
               LEFT JOIN "UserMedia" um ON um."mediaId" = m."id" AND um."userId" = @userId
               ${COVER_JOINS}
              WHERE mt."tagId" = @tagId AND mt."userId" IS NULL
                AND m."listRootId" IN (SELECT value FROM json_each(@roots))
              ORDER BY m."listSize" DESC, m."id"`
        )
        .all({ tagId, userId, roots: JSON.stringify(rootIds) }) as NukeItemRow[];

// ───── Spares ─────

export const setSpared = (userId: string, mediaId: string, spared: boolean): void => {
    if (spared) {
        db.prepare(
            `INSERT INTO "ClearOutSpare" ("userId", "mediaId") VALUES (?, ?)
             ON CONFLICT DO NOTHING`
        ).run(userId, mediaId);
    } else {
        db.prepare(`DELETE FROM "ClearOutSpare" WHERE "userId" = ? AND "mediaId" = ?`).run(
            userId,
            mediaId
        );
    }
};

// ───── Sends ─────

export interface ClearOutRow {
    id: string;
    userId: string | null;
    domain: string;
    kind: "pile" | "performer";
    tagId: string | null;
    summary: string;
    paramsJson: string;
    itemCount: number;
    bytes: number;
    createdAt: string;
    finishedAt: string | null;
}

export const create = (input: {
    userId: string;
    domain: string;
    kind: "pile" | "performer";
    tagId: string | null;
    summary: string;
    paramsJson: string;
}): string => {
    const id = randomUUID();

    db.prepare(
        `INSERT INTO "ClearOut" ("id", "userId", "domain", "kind", "tagId", "summary", "paramsJson")
         VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(id, input.userId, input.domain, input.kind, input.tagId, input.summary, input.paramsJson);

    return id;
};

export const findById = (id: string): ClearOutRow | undefined =>
    db.prepare(`SELECT * FROM "ClearOut" WHERE "id" = ?`).get(id) as ClearOutRow | undefined;

/** Counts one batch into its send. */
export const addProgress = (id: string, items: number, bytes: number): void => {
    db.prepare(
        `UPDATE "ClearOut" SET "itemCount" = "itemCount" + ?, "bytes" = "bytes" + ? WHERE "id" = ?`
    ).run(items, bytes, id);
};

export const finish = (id: string): void => {
    db.prepare(
        `UPDATE "ClearOut" SET "finishedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ? AND "finishedAt" IS NULL`
    ).run(id);
};

export interface ClearOutLineRow {
    id: string;
    summary: string;
    createdAt: string;
    deletedBy: string | null;
    openCount: number;
    openBytes: number;
}

/**
 * The sends with items still in the bin, of these libraries, newest first: what the bin lists as
 * one line each. Not an identical copy's entry (§10e), which was never the bin's.
 */
export const listOpen = (rootIds: string[]): ClearOutLineRow[] =>
    db
        .prepare(
            `SELECT c."id", c."summary", c."createdAt", u."displayName" AS "deletedBy",
                    count(*) AS "openCount", sum(t."bytes") AS "openBytes"
               FROM "ClearOut" c
               JOIN "TrashEntry" t ON t."clearOutId" = c."id"
               LEFT JOIN "User" u ON u."id" = c."userId"
              WHERE t."restoredAt" IS NULL AND t."purgedAt" IS NULL AND t."twinFileId" IS NULL
                AND t."rootId" IN (SELECT value FROM json_each(?))
              GROUP BY c."id"
              ORDER BY c."createdAt" DESC, c."id"`
        )
        .all(JSON.stringify(rootIds)) as ClearOutLineRow[];

/** A send's entries still in the bin, of these libraries, for restoring it whole. */
export const openEntries = (
    clearOutId: string,
    rootIds: string[]
): { id: string; mediaId: string | null; fileId: string | null }[] =>
    db
        .prepare(
            `SELECT "id", "mediaId", "fileId" FROM "TrashEntry"
              WHERE "clearOutId" = ? AND "restoredAt" IS NULL AND "purgedAt" IS NULL
                AND "twinFileId" IS NULL AND "rootId" IN (SELECT value FROM json_each(?))
              ORDER BY "deletedAt", "id"`
        )
        .all(clearOutId, JSON.stringify(rootIds)) as {
        id: string;
        mediaId: string | null;
        fileId: string | null;
    }[];
