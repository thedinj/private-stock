import {
    SUGGEST_LINE,
    SUGGEST_MARGIN,
    TAG_SETTLES_LINE,
    type MediaKind,
} from "@private-stock/core";

import { db } from "../db.js";

import { activeDecision } from "./faceDecisionRepo.js";

/**
 * Appearances (§5f "A person in a video"): one person in one item — what Suggestions shows and
 * asks about. Kept by the `faceAnchors` job, which writes only what changed; read here, and
 * decided about through their faces, so nothing is lost when a run makes them anew.
 */

/** A face as the appearances are made from it, in item order. */
export interface AppearanceSourceFace {
    id: string;
    mediaId: string;
    vectorIndex: number;
    eyes: number;
    score: number;
    kind: MediaKind;
    /** Taken out of grouping as "not one person": scored, but nobody's person. */
    scattered: 0 | 1;
    /** Added by somebody from a frame (§5f "A face the scan missed"): a person by itself. */
    added: 0 | 1;
    /**
     * Confirmed as somebody: not a new person. One set aside ("Not naming them") still is, and is
     * gathered with the rest — the list and the person's page leave set-aside faces out when they
     * read, so "Ask again" puts them back at once rather than after the next run (§5f).
     */
    confirmed: 0 | 1;
    /** The item's room (§21), whose performers alone it is scored against; null for none. */
    domain: string | null;
}

/**
 * Every face of these items, or of every item with `null`, item by item, with what an appearance
 * needs of it. Faces taken out of grouping as "not one person", which somebody said are nobody in
 * particular, are marked: they are part of no person.
 */
export const sourceFaces = (mediaIds: readonly string[] | null): AppearanceSourceFace[] =>
    db
        .prepare(
            `SELECT f."id", f."mediaId", f."vectorIndex", f."eyes", f."score", m."kind",
                    f."scatteredAt" IS NOT NULL AS "scattered",
                    f."tagId" IS NOT NULL AS "confirmed",
                    EXISTS (SELECT 1 FROM "AddedFace" ad WHERE ad."faceId" = f."id") AS "added",
                    r."domain"
               FROM "Face" f JOIN "Media" m ON m."id" = f."mediaId"
               LEFT JOIN "MediaRoot" r ON r."id" = m."listRootId"
              ${mediaIds === null ? "" : `WHERE f."mediaId" IN (SELECT value FROM json_each(?))`}
              ORDER BY f."mediaId", f."vectorIndex"`
        )
        .all(...(mediaIds === null ? [] : [JSON.stringify(mediaIds)])) as AppearanceSourceFace[];

/** Nobody has said who appearance `a` is, nor that it is not `tag`, and `tag` has a face to find. */
const openAs = (tag: string): string => `
       NOT EXISTS (SELECT 1 FROM "PerformerNoFace" nf WHERE nf."tagId" = ${tag})
       AND NOT EXISTS (SELECT 1 FROM "Face" f
                        WHERE f."appearanceId" = a."id"
                          AND (f."tagId" IS NOT NULL OR f."skippedAt" IS NOT NULL
                               OR f."scatteredAt" IS NOT NULL
                               OR EXISTS (SELECT 1 FROM "FaceRefusal" r
                                           WHERE r."faceId" = f."id" AND r."tagId" = ${tag}
                                             AND r."how" IS NOT 'inferred')))`;

/**
 * Settled by a tag (§5f): appearance `a` is taken to be its match, because its item is tagged with
 * them, however that came about, and nobody has said anything else of it. Read, never written: take
 * the tag off or say "not them" and it is open again, and it is never mistaken for a person's
 * confirmation, so a tag a face made cannot become evidence for that face. An EXISTS, so never
 * null and safe under NOT.
 */
export const SETTLED_BY_TAG = `EXISTS (
    SELECT 1 FROM "MediaTag" st
     WHERE st."mediaId" = a."mediaId" AND st."tagId" = a."matchTagId"
       AND st."userId" IS NULL AND a."score" >= ${TAG_SETTLES_LINE}
       AND ${openAs(`a."matchTagId"`)})`;

/**
 * The performer appearance `a` is taken to be for want of anybody else (§5f "Settled by a tag",
 * "One face, one performer"): the only person in an item tagged with one performer, other than by a
 * face, unless they look clearly like somebody else. Null where it does not say. For the item's
 * page alone: the performer's Faces tab still offers the item, which is where a reference starts.
 */
const ONLY_PERFORMER = `(
    SELECT st."tagId" FROM "MediaTag" st JOIN "Tag" g ON g."id" = st."tagId" AND g."kind" = 'performer'
     WHERE st."mediaId" = a."mediaId" AND st."userId" IS NULL AND st."source" <> 'ai'
       AND NOT EXISTS (SELECT 1 FROM "FaceAppearance" b
                        WHERE b."mediaId" = a."mediaId" AND b."id" <> a."id")
       AND NOT EXISTS (SELECT 1 FROM "MediaTag" mt
                         JOIN "Tag" t ON t."id" = mt."tagId" AND t."kind" = 'performer'
                        WHERE mt."mediaId" = a."mediaId" AND mt."userId" IS NULL
                          AND mt."tagId" <> st."tagId")
       AND NOT (a."matchTagId" IS NOT NULL AND a."matchTagId" <> st."tagId"
                AND coalesce(a."score", 0) >= ${SUGGEST_LINE}
                AND coalesce(a."score", 0) - coalesce(a."second", 0) >= ${SUGGEST_MARGIN})
       AND ${openAs(`st."tagId"`)})`;

/** One appearance as a run made it. */
export interface NewAppearance {
    id: string;
    mediaId: string;
    faceIds: string[];
    bestFaceId: string;
    legible: boolean;
    matchTagId: string | null;
    score: number | null;
    second: number | null;
    /** Who `second` is (§5f "How sure"); null where there is no runner-up. */
    secondTagId: string | null;
    /** The clearest face alone against the match, beside the person's `score`. */
    bestFaceScore: number | null;
    /** The new person it is part of (§5f "New people"), if any worth asking about. */
    newPersonId: string | null;
}

/** What a run may change of an appearance it keeps: its match, and its new person. */
export type AppearanceScore = Pick<
    NewAppearance,
    "id" | "matchTagId" | "score" | "second" | "secondTagId" | "bestFaceScore" | "newPersonId"
>;

/**
 * Every appearance as the table has it, or these items' only, with its faces: what a run that starts
 * afresh compares its own to, so that a person gathered the same as before keeps their row.
 */
export const writtenAppearances = (mediaIds: readonly string[] | null): NewAppearance[] => {
    const faces = new Map<string, string[]>();
    const ofItems = mediaIds === null ? "" : `AND "mediaId" IN (SELECT value FROM json_each(?))`;
    const params = mediaIds === null ? [] : [JSON.stringify(mediaIds)];

    for (const row of db
        .prepare(
            `SELECT "appearanceId", "id" FROM "Face" WHERE "appearanceId" IS NOT NULL ${ofItems}
              ORDER BY "appearanceId", "vectorIndex"`
        )
        .all(...params) as { appearanceId: string; id: string }[]) {
        const list = faces.get(row.appearanceId) ?? [];
        list.push(row.id);
        faces.set(row.appearanceId, list);
    }

    return (
        db
            .prepare(
                `SELECT "id", "mediaId", "bestFaceId", "legible", "matchTagId", "score", "second",
                        "secondTagId", "bestFaceScore", "newPersonId"
                   FROM "FaceAppearance" WHERE 1 ${ofItems}`
            )
            .all(...params) as (Omit<NewAppearance, "faceIds" | "legible"> & {
            legible: 1 | null;
        })[]
    ).map((row) => ({ ...row, legible: row.legible === 1, faceIds: faces.get(row.id) ?? [] }));
};

/**
 * A run's changes to the appearances, in one transaction so a reader never sees half of one:
 * those gone removed and their faces freed, those new written with their faces, and those kept
 * given their new match and new person. An item or performer deleted while the run worked is
 * passed over rather than failing the write; the deletion marked what it touched stale.
 */
export const writeAppearances = (changes: {
    removed: readonly string[];
    added: readonly NewAppearance[];
    rescored: readonly AppearanceScore[];
}): void => {
    const free = db.prepare(`UPDATE "Face" SET "appearanceId" = NULL WHERE "appearanceId" = ?`);
    const remove = db.prepare(`DELETE FROM "FaceAppearance" WHERE "id" = ?`);
    const insert = db.prepare(
        `INSERT INTO "FaceAppearance"
             ("id", "mediaId", "faceCount", "bestFaceId", "legible", "matchTagId", "score", "second",
              "secondTagId", "bestFaceScore", "newPersonId")
         SELECT @id, @mediaId, @faceCount, @bestFaceId, @legible,
                (SELECT "id" FROM "Tag" WHERE "id" = @matchTagId), @score, @second,
                (SELECT "id" FROM "Tag" WHERE "id" = @secondTagId), @bestFaceScore, @newPersonId
          WHERE EXISTS (SELECT 1 FROM "Media" WHERE "id" = @mediaId)`
    );
    const member = db.prepare(`UPDATE "Face" SET "appearanceId" = ? WHERE "id" = ?`);
    const rescore = db.prepare(
        `UPDATE "FaceAppearance"
            SET "matchTagId" = @matchTagId, "score" = @score, "second" = @second,
                "secondTagId" = (SELECT "id" FROM "Tag" WHERE "id" = @secondTagId),
                "bestFaceScore" = @bestFaceScore, "newPersonId" = @newPersonId
          WHERE "id" = @id AND (@matchTagId IS NULL
                                OR EXISTS (SELECT 1 FROM "Tag" WHERE "id" = @matchTagId))`
    );

    db.transaction(() => {
        for (const id of changes.removed) {
            free.run(id);
            remove.run(id);
        }

        for (const row of changes.added) {
            insert.run({
                id: row.id,
                mediaId: row.mediaId,
                faceCount: row.faceIds.length,
                bestFaceId: row.bestFaceId,
                legible: row.legible ? 1 : null,
                matchTagId: row.matchTagId,
                score: row.score,
                second: row.second,
                secondTagId: row.secondTagId,
                bestFaceScore: row.bestFaceScore,
                newPersonId: row.newPersonId,
            });

            for (const faceId of row.faceIds) member.run(row.id, faceId);
        }

        for (const row of changes.rescored) rescore.run(row);
    })();
};

/** The lines a suggestion is drawn at (§5f "Suggestions"), from core. */
export interface SuggestLines {
    line: number;
    margin: number;
}

const visible = (rootIds: readonly string[], params: Record<string, unknown>): string => {
    rootIds.forEach((id, i) => {
        params[`root${i}`] = id;
    });

    return rootIds.length === 0
        ? "0"
        : `m."listable" = 1 AND m."listRootId" IN (${rootIds.map((_, i) => `:root${i}`).join(", ")})`;
};

/**
 * Nobody has settled whether appearance `a` is the performer `tag` (a column): the item does not
 * carry them and was not refused for them, and none of its faces is confirmed as anybody, set
 * aside as nobody to name ("Not naming them"), or refused for them by somebody who saw it.
 */
const undecidedFor = (tag: string): string => `
    NOT EXISTS (SELECT 1 FROM "MediaTag" mt
                     WHERE mt."mediaId" = a."mediaId" AND mt."tagId" = ${tag})
    AND NOT EXISTS (SELECT 1 FROM "ItemRefusal" ir
                     WHERE ir."mediaId" = a."mediaId" AND ir."tagId" = ${tag})
    AND NOT EXISTS (SELECT 1 FROM "PerformerNoFace" nf WHERE nf."tagId" = ${tag})
    AND NOT EXISTS (SELECT 1 FROM "Face" f
                     WHERE f."appearanceId" = a."id"
                       AND (f."tagId" IS NOT NULL OR f."skippedAt" IS NOT NULL
                            OR EXISTS (SELECT 1 FROM "FaceRefusal" r
                                        WHERE r."faceId" = f."id" AND r."tagId" = ${tag}
                                          AND r."how" IS NOT 'inferred')))`;

/**
 * What makes an appearance a suggestion for its best match (§5f "Suggestions"): legible, clearly
 * them, undecided, and not set aside as "unsure if this is them".
 */
const SUGGESTED = `
    a."matchTagId" IS NOT NULL AND a."legible" = 1 AND a."score" - a."second" >= :margin
    AND a."score" >= :line
    AND ${undecidedFor(`a."matchTagId"`)}
    AND NOT EXISTS (SELECT 1 FROM "Face" f
                      JOIN "FaceSetAside" s ON s."faceId" = f."id" AND s."tagId" = a."matchTagId"
                     WHERE f."appearanceId" = a."id")`;

/**
 * The people set aside as unsure, each with the performer (`held."tagId"`). Found by what was said
 * and not by the score, which may since have moved below the line or to somebody else: what was
 * set aside stays where it was put.
 */
const HELD = `(SELECT DISTINCT s."tagId", f."appearanceId"
                 FROM "FaceSetAside" s JOIN "Face" f ON f."id" = s."faceId"
                WHERE f."appearanceId" IS NOT NULL)`;

/** Every performer with suggestions, and how many, most first. */
export const suggestedPerformers = (
    rootIds: readonly string[],
    lines: SuggestLines,
    kind: MediaKind | null
): { tagId: string; count: number }[] => {
    const params: Record<string, unknown> = { ...lines, kind };
    const where = visible(rootIds, params);

    return db
        .prepare(
            `SELECT a."matchTagId" AS "tagId", count(*) AS "count"
               FROM "FaceAppearance" a JOIN "Media" m ON m."id" = a."mediaId"
              WHERE ${where} AND (:kind IS NULL OR m."kind" = :kind) AND ${SUGGESTED}
              GROUP BY a."matchTagId"
              ORDER BY "count" DESC, a."matchTagId"`
        )
        .all(params) as { tagId: string; count: number }[];
};

/** Every performer with suggestions set aside, and how many, most first. */
export const setAsidePerformers = (
    rootIds: readonly string[],
    kind: MediaKind | null
): { tagId: string; count: number }[] => {
    const params: Record<string, unknown> = { kind };
    const where = visible(rootIds, params);

    return db
        .prepare(
            `SELECT held."tagId", count(*) AS "count"
               FROM ${HELD} held
               JOIN "FaceAppearance" a ON a."id" = held."appearanceId"
               JOIN "Media" m ON m."id" = a."mediaId"
              WHERE ${where} AND (:kind IS NULL OR m."kind" = :kind)
                AND ${undecidedFor(`held."tagId"`)}
              GROUP BY held."tagId"
              ORDER BY "count" DESC, held."tagId"`
        )
        .all(params) as { tagId: string; count: number }[];
};

/** Where a person set aside who no longer matches best sorts: below every score, a cosine. */
export const UNSCORED = -2;

/** A suggested appearance, as a card shows it. */
export interface SuggestionRow {
    id: string;
    mediaId: string;
    kind: MediaKind;
    title: string;
    faceCount: number;
    bestFaceId: string;
    score: number;
    second: number;
    bestFaceScore: number | null;
    named: 0 | 1;
}

/**
 * One performer's suggestions, surest first, a page at a time after `after` (a score and an id).
 */
export const suggestions = (query: {
    tagId: string;
    rootIds: readonly string[];
    lines: SuggestLines;
    kind: MediaKind | null;
    after: { score: number; id: string } | null;
    limit: number;
}): SuggestionRow[] => {
    const params: Record<string, unknown> = {
        ...query.lines,
        tagId: query.tagId,
        kind: query.kind,
        afterScore: query.after?.score ?? null,
        afterId: query.after?.id ?? null,
        limit: query.limit,
    };
    const where = visible(query.rootIds, params);

    return db
        .prepare(
            `SELECT a."id", a."mediaId", m."kind", m."title", a."faceCount", a."bestFaceId", a."score",
                    a."second", a."bestFaceScore",
                    EXISTS (SELECT 1 FROM "MediaMention" mm
                             WHERE mm."mediaId" = a."mediaId" AND mm."tagId" = a."matchTagId") AS "named"
               FROM "FaceAppearance" a JOIN "Media" m ON m."id" = a."mediaId"
              WHERE a."matchTagId" = :tagId AND ${where} AND (:kind IS NULL OR m."kind" = :kind)
                AND ${SUGGESTED}
                AND (:afterScore IS NULL OR a."score" < :afterScore
                     OR (a."score" = :afterScore AND a."id" > :afterId))
              ORDER BY a."score" DESC, a."id"
              LIMIT :limit`
        )
        .all(params) as SuggestionRow[];
};

/**
 * One performer's suggestions set aside, a page at a time as `suggestions` is. Scored only where
 * they are still the best match; the rest, last, carry no score: it would be somebody else's.
 */
export const setAsideSuggestions = (query: {
    tagId: string;
    rootIds: readonly string[];
    kind: MediaKind | null;
    after: { score: number; id: string } | null;
    limit: number;
}): (Omit<SuggestionRow, "score" | "second"> & {
    score: number | null;
    second: number | null;
})[] => {
    const params: Record<string, unknown> = {
        tagId: query.tagId,
        kind: query.kind,
        afterScore: query.after?.score ?? null,
        afterId: query.after?.id ?? null,
        limit: query.limit,
    };
    const where = visible(query.rootIds, params);
    const theirs = (column: string): string =>
        `CASE WHEN a."matchTagId" = :tagId THEN a."${column}" END`;
    const order = `coalesce(${theirs("score")}, ${UNSCORED})`;

    return db
        .prepare(
            `SELECT a."id", a."mediaId", m."kind", m."title", a."faceCount", a."bestFaceId",
                    ${theirs("score")} AS "score", ${theirs("second")} AS "second",
                    ${theirs("bestFaceScore")} AS "bestFaceScore",
                    EXISTS (SELECT 1 FROM "MediaMention" mm
                             WHERE mm."mediaId" = a."mediaId" AND mm."tagId" = held."tagId") AS "named"
               FROM ${HELD} held
               JOIN "FaceAppearance" a ON a."id" = held."appearanceId"
               JOIN "Media" m ON m."id" = a."mediaId"
              WHERE held."tagId" = :tagId AND ${where} AND (:kind IS NULL OR m."kind" = :kind)
                AND ${undecidedFor(`held."tagId"`)}
                AND (:afterScore IS NULL OR ${order} < :afterScore
                     OR (${order} = :afterScore AND a."id" > :afterId))
              ORDER BY ${order} DESC, a."id"
              LIMIT :limit`
        )
        .all(params) as ReturnType<typeof setAsideSuggestions>;
};

/** The faces of these appearances, clearest first within each: what a card shows and decides. */
export const appearanceFaces = (
    appearanceIds: readonly string[]
): {
    appearanceId: string;
    id: string;
    mediaId: string;
    kind: MediaKind;
    atMs: number | null;
    x: number;
    y: number;
    w: number;
    h: number;
}[] =>
    db
        .prepare(
            `SELECT f."appearanceId", f."id", f."mediaId", m."kind", f."atMs", f."x", f."y", f."w", f."h"
               FROM "Face" f JOIN "Media" m ON m."id" = f."mediaId"
              WHERE f."appearanceId" IN (SELECT value FROM json_each(?))
              ORDER BY f."appearanceId", f."eyes" * f."score" DESC`
        )
        .all(JSON.stringify(appearanceIds)) as ReturnType<typeof appearanceFaces>;

/** Of these faces, those on this item: what a decision about one appearance may touch. */
export const facesOnItem = (mediaId: string, faceIds: readonly string[]): string[] =>
    db
        .prepare(
            `SELECT "id" FROM "Face"
              WHERE "mediaId" = ? AND "id" IN (SELECT value FROM json_each(?))`
        )
        .pluck()
        .all(mediaId, JSON.stringify(faceIds)) as string[];

/**
 * "That's them", of one person in one item: their faces confirmed — the one shown as `shown`, the
 * rest as `inferred` — and any refusal of them for the performer withdrawn, the later word. Faces
 * already somebody's stay theirs. Returns the faces confirmed.
 */
export const confirmPerson = (
    faceIds: readonly string[],
    shownFaceId: string,
    tagId: string,
    userId: string
): number => {
    const params = {
        ids: JSON.stringify(faceIds),
        shown: shownFaceId,
        tagId,
        userId,
        decision: activeDecision(),
    };

    db.prepare(
        `DELETE FROM "FaceRefusal"
          WHERE "tagId" = :tagId AND "faceId" IN (SELECT value FROM json_each(:ids))`
    ).run(params);
    clearSetAside(faceIds, tagId);

    return db
        .prepare(
            `UPDATE "Face"
                SET "tagId" = :tagId, "decidedByUserId" = :userId, "decidedAt" = CURRENT_TIMESTAMP,
                    "decidedHow" = CASE WHEN "id" = :shown THEN 'shown' ELSE 'inferred' END,
                    "decisionId" = :decision
              WHERE "id" IN (SELECT value FROM json_each(:ids)) AND "tagId" IS NULL`
        )
        .run(params).changes;
};

/** "Not them", of one person in one item: their faces refused for the performer. */
export const refusePerson = (
    faceIds: readonly string[],
    shownFaceId: string,
    tagId: string,
    userId: string
): number => {
    clearSetAside(faceIds, tagId);

    return db
        .prepare(
            `INSERT OR IGNORE INTO "FaceRefusal" ("faceId", "tagId", "decidedByUserId", "how", "decisionId")
             SELECT value, :tagId, :userId,
                    CASE WHEN value = :shown THEN 'shown' ELSE 'inferred' END, :decision
               FROM json_each(:ids)`
        )
        .run({
            ids: JSON.stringify(faceIds),
            shown: shownFaceId,
            tagId,
            userId,
            decision: activeDecision(),
        }).changes;
};

/** These faces no longer set aside for the performer. Returns the decision behind each, if any. */
const clearSetAside = (faceIds: readonly string[], tagId: string): (string | null)[] =>
    db
        .prepare(
            `DELETE FROM "FaceSetAside"
              WHERE "tagId" = ? AND "faceId" IN (SELECT value FROM json_each(?))
          RETURNING "decisionId"`
        )
        .pluck()
        .all(tagId, JSON.stringify(faceIds)) as (string | null)[];

/** "Unsure", of one person in one item: not suggested as the performer until asked again. */
export const setAsideSuggestion = (
    faceIds: readonly string[],
    tagId: string,
    userId: string
): number =>
    db
        .prepare(
            `INSERT OR IGNORE INTO "FaceSetAside" ("faceId", "tagId", "decidedByUserId", "decisionId")
             SELECT value, ?, ?, ? FROM json_each(?)`
        )
        .run(tagId, userId, activeDecision(), JSON.stringify(faceIds)).changes;

/**
 * "Ask again", of one person set aside: a suggestion once more. A press that then holds nobody is
 * marked undone, so History offers no Undo that would do nothing. Returns the faces changed.
 */
export const askSuggestionAgain = (
    faceIds: readonly string[],
    tagId: string,
    userId: string
): number => {
    const cleared = clearSetAside(faceIds, tagId);

    db.prepare(
        `UPDATE "FaceDecision" SET "undoneAt" = CURRENT_TIMESTAMP, "undoneByUserId" = ?
          WHERE "id" IN (SELECT value FROM json_each(?)) AND "undoneAt" IS NULL
            AND "verdict" = 'later'
            AND NOT EXISTS (SELECT 1 FROM "FaceSetAside" s
                             WHERE s."decisionId" = "FaceDecision"."id")`
    ).run(userId, JSON.stringify(cleared));

    return cleared.length;
};

/** A person in an item as a performer's page lists them: their clearest face and how many. */
export interface PersonRow {
    mediaId: string;
    kind: MediaKind;
    title: string;
    bestFaceId: string;
    moments: number;
}

const pageOf = (rows: PersonRow[], total: number): { rows: PersonRow[]; total: number } => ({
    rows,
    total,
});

/**
 * A performer's confirmed people (§5f "Their faces"): one an item, the item's faces confirmed as
 * them, their clearest first, the most recently decided items first.
 */
export const confirmedPeople = (
    tagId: string,
    rootIds: readonly string[],
    offset: number,
    limit: number
): { rows: PersonRow[]; total: number } => {
    const params: Record<string, unknown> = { tagId, offset, limit };
    const where = visible(rootIds, params);
    const ranked = `
        SELECT f."mediaId", m."kind", m."title", f."id",
               row_number() OVER (PARTITION BY f."mediaId" ORDER BY f."eyes" * f."score" DESC) AS "n",
               count(*) OVER (PARTITION BY f."mediaId") AS "moments",
               max(f."decidedAt") OVER (PARTITION BY f."mediaId") AS "at"
          FROM "Face" f JOIN "Media" m ON m."id" = f."mediaId"
         WHERE f."tagId" = :tagId AND ${where}`;

    return pageOf(
        db
            .prepare(
                `SELECT "mediaId", "kind", "title", "id" AS "bestFaceId", "moments"
                   FROM (${ranked}) WHERE "n" = 1
                  ORDER BY "at" DESC, "mediaId" LIMIT :limit OFFSET :offset`
            )
            .all(params) as PersonRow[],
        db.prepare(`SELECT count(*) FROM (${ranked}) WHERE "n" = 1`).pluck().get(params) as number
    );
};

/**
 * A performer's ruled-out people (§5f "Their faces"): one an item, the item's faces refused for
 * them — those somebody saw, or every one with `all` — the most recently refused first.
 */
export const refusedPeople = (
    tagId: string,
    rootIds: readonly string[],
    all: boolean,
    offset: number,
    limit: number
): { rows: PersonRow[]; total: number } => {
    const params: Record<string, unknown> = { tagId, offset, limit, all: all ? 1 : 0 };
    const where = visible(rootIds, params);
    const ranked = `
        SELECT f."mediaId", m."kind", m."title", f."id",
               row_number() OVER (PARTITION BY f."mediaId" ORDER BY f."eyes" * f."score" DESC) AS "n",
               count(*) OVER (PARTITION BY f."mediaId") AS "moments",
               max(r."decidedAt") OVER (PARTITION BY f."mediaId") AS "at"
          FROM "FaceRefusal" r JOIN "Face" f ON f."id" = r."faceId"
          JOIN "Media" m ON m."id" = f."mediaId"
         WHERE r."tagId" = :tagId AND (:all = 1 OR r."how" IS NOT 'inferred') AND ${where}`;

    return pageOf(
        db
            .prepare(
                `SELECT "mediaId", "kind", "title", "id" AS "bestFaceId", "moments"
                   FROM (${ranked}) WHERE "n" = 1
                  ORDER BY "at" DESC, "mediaId" LIMIT :limit OFFSET :offset`
            )
            .all(params) as PersonRow[],
        db.prepare(`SELECT count(*) FROM (${ranked}) WHERE "n" = 1`).pluck().get(params) as number
    );
};

/** The faces of a performer's people on these items: confirmed as them, or refused for them. */
export const performerFacesOn = (
    tagId: string,
    mediaIds: readonly string[],
    which: "confirmed" | "refused",
    all = true
): {
    id: string;
    mediaId: string;
    kind: MediaKind;
    atMs: number | null;
    x: number;
    y: number;
    w: number;
    h: number;
}[] =>
    db
        .prepare(
            `SELECT f."id", f."mediaId", m."kind", f."atMs", f."x", f."y", f."w", f."h"
               FROM "Face" f JOIN "Media" m ON m."id" = f."mediaId"
              WHERE f."mediaId" IN (SELECT value FROM json_each(:ids))
                AND ${
                    which === "confirmed"
                        ? `f."tagId" = :tagId`
                        : `EXISTS (SELECT 1 FROM "FaceRefusal" r
                                    WHERE r."faceId" = f."id" AND r."tagId" = :tagId
                                      AND (:all = 1 OR r."how" IS NOT 'inferred'))`
                }
              ORDER BY f."mediaId", f."eyes" * f."score" DESC`
        )
        .all({ ids: JSON.stringify(mediaIds), tagId, all: all ? 1 : 0 }) as ReturnType<
        typeof performerFacesOn
    >;

/**
 * A performer's own items with nobody on them confirmed or settled as them, and people to pick from (§5f
 * "Their faces"): tagged by hand or by name — never by a face, or a face would vouch for itself —
 * newest tag first.
 */
export const unconfirmedItems = (
    tagId: string,
    rootIds: readonly string[],
    offset: number,
    limit: number
): { mediaIds: string[]; total: number } => {
    const params: Record<string, unknown> = { tagId, offset, limit };
    const where = visible(rootIds, params);
    const from = `FROM "MediaTag" mt JOIN "Media" m ON m."id" = mt."mediaId"
                  WHERE mt."tagId" = :tagId AND mt."userId" IS NULL AND mt."source" <> 'ai' AND ${where}
                    AND NOT EXISTS (SELECT 1 FROM "Face" f
                                     WHERE f."mediaId" = mt."mediaId" AND f."tagId" = :tagId)
                    AND NOT EXISTS (SELECT 1 FROM "FaceAppearance" a
                                     WHERE a."mediaId" = mt."mediaId" AND a."matchTagId" = :tagId
                                       AND ${SETTLED_BY_TAG})
                    AND EXISTS (SELECT 1 FROM "FaceAppearance" a WHERE a."mediaId" = mt."mediaId")`;

    return {
        mediaIds: db
            .prepare(
                `SELECT mt."mediaId" ${from}
                  ORDER BY mt."createdAt" DESC, mt."mediaId" LIMIT :limit OFFSET :offset`
            )
            .pluck()
            .all(params) as string[],
        total: db.prepare(`SELECT count(*) ${from}`).pluck().get(params) as number,
    };
};

/**
 * The people taken to be a performer because their item is tagged with them (§5f "Settled by a
 * tag"), the least alike first: where a wrong one would be.
 */
export const settledPeople = (
    tagId: string,
    rootIds: readonly string[],
    offset: number,
    limit: number
): { rows: (PersonRow & { id: string })[]; total: number } => {
    const params: Record<string, unknown> = { tagId, offset, limit };
    const from = `FROM "FaceAppearance" a JOIN "Media" m ON m."id" = a."mediaId"
                  WHERE a."matchTagId" = :tagId AND ${visible(rootIds, params)} AND ${SETTLED_BY_TAG}`;

    return {
        rows: db
            .prepare(
                `SELECT a."id", a."mediaId", m."kind", m."title", a."bestFaceId",
                        a."faceCount" AS "moments" ${from}
                  ORDER BY a."score", a."id" LIMIT :limit OFFSET :offset`
            )
            .all(params) as (PersonRow & { id: string })[],
        total: db.prepare(`SELECT count(*) ${from}`).pluck().get(params) as number,
    };
};

/** The people on these items — legible first, then the most seen — with their item's title. */
export const peopleOn = (
    mediaIds: readonly string[]
): {
    id: string;
    mediaId: string;
    kind: MediaKind;
    title: string;
    bestFaceId: string;
    moments: number;
}[] =>
    db
        .prepare(
            `SELECT a."id", a."mediaId", m."kind", m."title", a."bestFaceId", a."faceCount" AS "moments"
               FROM "FaceAppearance" a JOIN "Media" m ON m."id" = a."mediaId"
              WHERE a."mediaId" IN (SELECT value FROM json_each(?))
              ORDER BY a."mediaId", a."legible" IS NULL, a."faceCount" DESC`
        )
        .all(JSON.stringify(mediaIds)) as ReturnType<typeof peopleOn>;

/**
 * "Not them after all", of a performer's confirmed person: the confirmations taken back and the
 * faces refused for them, so they are not suggested again. The item's tag is the undo list's.
 * Returns the faces changed.
 */
export const takeBackPerson = (
    faceIds: readonly string[],
    shownFaceId: string,
    tagId: string,
    userId: string
): number => {
    db.prepare(
        `UPDATE "Face"
            SET "tagId" = NULL, "decidedByUserId" = NULL, "decidedAt" = NULL, "decidedHow" = NULL,
                "decisionId" = NULL
          WHERE "tagId" = ? AND "id" IN (SELECT value FROM json_each(?))`
    ).run(tagId, JSON.stringify(faceIds));

    return refusePerson(faceIds, shownFaceId, tagId, userId);
};

/**
 * The performers any of these faces was refused for by somebody who saw it: who a person in an
 * item is not offered as.
 */
export const refusedTagsOf = (faceIds: readonly string[]): string[] =>
    db
        .prepare(
            `SELECT DISTINCT "tagId" FROM "FaceRefusal"
              WHERE "faceId" IN (SELECT value FROM json_each(?)) AND "how" IS NOT 'inferred'`
        )
        .pluck()
        .all(JSON.stringify(faceIds)) as string[];

/** Ruled out by mistake: these faces' refusals for the performer withdrawn, undecided again. */
export const restorePerson = (faceIds: readonly string[], tagId: string): number =>
    db
        .prepare(
            `DELETE FROM "FaceRefusal"
              WHERE "tagId" = ? AND "faceId" IN (SELECT value FROM json_each(?))`
        )
        .run(tagId, JSON.stringify(faceIds)).changes;

/** One person in an item as its page shows them: what they were matched to, and what is decided. */
export interface ItemPersonRow {
    id: string;
    bestFaceId: string;
    moments: number;
    legible: 0 | 1;
    matchTagId: string | null;
    score: number | null;
    second: number | null;
    secondTagId: string | null;
    bestFaceScore: number | null;
    /** The performer any of their faces is confirmed as, if one is. */
    confirmedTagId: string | null;
    /** Whether a face of theirs somebody saw was refused for the match. */
    refusedMatch: 0 | 1;
    /** Whether a face of theirs is set aside ("Not naming them"), as New people reads it. */
    setAside: 0 | 1;
    /** Who the item's tags settle that they are (§5f "Settled by a tag"), if they do. */
    settledTagId: string | null;
}

/** The people in one item (§5f "People in this item"), the most seen first. */
export const itemPeople = (mediaId: string): ItemPersonRow[] =>
    db
        .prepare(
            `SELECT a."id", a."bestFaceId", a."faceCount" AS "moments", a."legible" IS NOT NULL AS "legible",
                    a."matchTagId", a."score", a."second", a."secondTagId", a."bestFaceScore",
                    (SELECT f."tagId" FROM "Face" f
                      WHERE f."appearanceId" = a."id" AND f."tagId" IS NOT NULL
                      GROUP BY f."tagId" ORDER BY count(*) DESC LIMIT 1) AS "confirmedTagId",
                    EXISTS (SELECT 1 FROM "Face" f JOIN "FaceRefusal" r ON r."faceId" = f."id"
                             WHERE f."appearanceId" = a."id" AND r."tagId" = a."matchTagId"
                               AND r."how" IS NOT 'inferred') AS "refusedMatch",
                    EXISTS (SELECT 1 FROM "Face" f
                             WHERE f."appearanceId" = a."id" AND f."skippedAt" IS NOT NULL) AS "setAside",
                    CASE WHEN ${SETTLED_BY_TAG} THEN a."matchTagId" ELSE ${ONLY_PERFORMER} END
                        AS "settledTagId"
               FROM "FaceAppearance" a
              WHERE a."mediaId" = ?
              ORDER BY a."faceCount" DESC, a."id"`
        )
        .all(mediaId) as ItemPersonRow[];

/** Every face of the person a face is part of in its item: the face alone where it is in none. */
export const personOf = (faceId: string): string[] => {
    const faces = db
        .prepare(
            `SELECT f."id" FROM "Face" f
              WHERE f."appearanceId" = (SELECT "appearanceId" FROM "Face" WHERE "id" = ?)`
        )
        .pluck()
        .all(faceId) as string[];

    return faces.length > 0 ? faces : [faceId];
};

/** Nobody has said who appearance `a`, gathered as a new person, is: not named, put off or taken out. */
const STILL_NEW = `NOT ${SETTLED_BY_TAG}
           AND NOT EXISTS (SELECT 1 FROM "Face" f
                            WHERE f."appearanceId" = a."id"
                              AND (f."tagId" IS NOT NULL OR f."skippedAt" IS NOT NULL
                                   OR f."scatteredAt" IS NOT NULL))`;

/**
 * The people in an item who are part of a new person (§5f "New people"), by appearance: which, and
 * how many *other* items this viewer can see have them. None for somebody seen nowhere else.
 */
export const newPeopleOnItem = (
    mediaId: string,
    rootIds: readonly string[]
): { id: string; newPersonId: string; items: number }[] => {
    const params: Record<string, unknown> = { mediaId };
    const where = visible(rootIds, params);

    return db
        .prepare(
            `SELECT h."id", h."newPersonId", count(DISTINCT a."mediaId") AS "items"
               FROM "FaceAppearance" h
               JOIN "FaceAppearance" a ON a."newPersonId" = h."newPersonId"
                                      AND a."mediaId" <> h."mediaId"
               JOIN "Media" m ON m."id" = a."mediaId"
              WHERE h."mediaId" = :mediaId AND ${where} AND ${STILL_NEW}
              GROUP BY h."id"`
        )
        .all(params) as { id: string; newPersonId: string; items: number }[];
};

/**
 * New people worth asking about (§5f "New people"): gatherings on enough items this viewer can
 * see, the most items first, a page at a time, with how many there are.
 */
export const newPeople = (
    rootIds: readonly string[],
    minItems: number,
    offset: number,
    limit: number
): { rows: { newPersonId: string; items: number }[]; total: number } => {
    const params: Record<string, unknown> = { minItems, offset, limit };
    const where = visible(rootIds, params);
    const gathered = `
        SELECT a."newPersonId", count(DISTINCT a."mediaId") AS "items"
          FROM "FaceAppearance" a JOIN "Media" m ON m."id" = a."mediaId"
         WHERE a."newPersonId" IS NOT NULL AND ${where} AND ${STILL_NEW}
         GROUP BY a."newPersonId" HAVING "items" >= :minItems`;

    return {
        rows: db
            .prepare(
                `SELECT * FROM (${gathered}) ORDER BY "items" DESC, "newPersonId" LIMIT :limit OFFSET :offset`
            )
            .all(params) as { newPersonId: string; items: number }[],
        total: db.prepare(`SELECT count(*) FROM (${gathered})`).pluck().get(params) as number,
    };
};

/**
 * The people of these new people still undecided, on items this viewer can see: at most `each`
 * a gathering, legible and most seen first, one an item.
 */
export const newPersonPeople = (
    newPersonIds: readonly string[],
    rootIds: readonly string[],
    each: number
): {
    id: string;
    newPersonId: string;
    mediaId: string;
    kind: MediaKind;
    title: string;
    bestFaceId: string;
    moments: number;
    /** The performer they are nearest, short of matching (§5f "How sure"), and by how much. */
    matchTagId: string | null;
    matchName: string | null;
    score: number | null;
    second: number | null;
}[] => {
    const params: Record<string, unknown> = { ids: JSON.stringify(newPersonIds), each };
    const where = visible(rootIds, params);

    return db
        .prepare(
            `SELECT "id", "newPersonId", "mediaId", "kind", "title", "bestFaceId", "moments",
                    "matchTagId", "matchName", "score", "second" FROM (
                 SELECT a."id", a."newPersonId", a."mediaId", m."kind", m."title", a."bestFaceId",
                        a."faceCount" AS "moments", t."id" AS "matchTagId", t."name" AS "matchName",
                        a."score", a."second",
                        row_number() OVER (PARTITION BY a."newPersonId", a."mediaId"
                                           ORDER BY a."faceCount" DESC) AS "perItem",
                        row_number() OVER (PARTITION BY a."newPersonId"
                                           ORDER BY a."legible" IS NULL, a."faceCount" DESC, a."id") AS "n"
                   FROM "FaceAppearance" a JOIN "Media" m ON m."id" = a."mediaId"
                   LEFT JOIN "Tag" t ON t."id" = a."matchTagId"
                  WHERE a."newPersonId" IN (SELECT value FROM json_each(:ids)) AND ${where}
                    AND ${STILL_NEW}
             ) WHERE "perItem" = 1 AND "n" <= :each
             ORDER BY "newPersonId", "n"`
        )
        .all(params) as ReturnType<typeof newPersonPeople>;
};

/**
 * The library performers these items already name, each with how (§5f "New people", "Names on
 * their items"): carried as a tag, or named by the item's own text — its file name, title, the
 * screen (OCR) or its metadata. Leaves out a performer confirmed on another face in that item —
 * then the item's tag is about somebody else there — and a name refused for the item.
 */
export const namesOnItems = (
    mediaIds: readonly string[]
): {
    tagId: string;
    mediaId: string;
    source: "tagged" | "filename" | "title" | "screen" | "metadata";
}[] =>
    mediaIds.length === 0
        ? []
        : (db
              .prepare(
                  `WITH "wanted" AS (SELECT value AS "mediaId" FROM json_each(:ids))
                   SELECT mt."tagId", mt."mediaId", 'tagged' AS "source"
                     FROM "wanted" w
                     JOIN "MediaTag" mt ON mt."mediaId" = w."mediaId" AND mt."userId" IS NULL
                     JOIN "Tag" t ON t."id" = mt."tagId" AND t."kind" = 'performer' AND t."ownerId" IS NULL
                    WHERE NOT EXISTS (SELECT 1 FROM "Face" f
                                       WHERE f."tagId" = mt."tagId" AND f."mediaId" = mt."mediaId")
                   UNION
                   SELECT mm."tagId", mm."mediaId", mm."field" AS "source"
                     FROM "wanted" w
                     JOIN "MediaMention" mm ON mm."mediaId" = w."mediaId"
                     JOIN "Tag" t ON t."id" = mm."tagId" AND t."kind" = 'performer' AND t."ownerId" IS NULL
                    WHERE NOT EXISTS (SELECT 1 FROM "Face" f
                                       WHERE f."tagId" = mm."tagId" AND f."mediaId" = mm."mediaId")
                      AND NOT EXISTS (SELECT 1 FROM "ItemRefusal" r
                                       WHERE r."mediaId" = mm."mediaId" AND r."tagId" = mm."tagId")`
              )
              .all({ ids: JSON.stringify([...new Set(mediaIds)]) }) as ReturnType<
              typeof namesOnItems
          >);

/** A person in an item set aside ("Not naming them"), with the press that did it. */
export interface SetAsideRow {
    decisionId: string;
    decidedAt: string;
    id: string;
    mediaId: string;
    kind: MediaKind;
    title: string;
    bestFaceId: string;
    moments: number;
}

/**
 * People set aside and not named since (§5f "New people", "Set aside"), a press at a time: those
 * still on the most items first, as New people orders its own, the latest press first among
 * equals. Each "Not naming them" with the people in items it still holds, on items this viewer can
 * see; a page from `offset`.
 */
export const setAsidePeopleByPress = (
    rootIds: readonly string[],
    offset: number,
    limit: number
): { rows: SetAsideRow[]; more: boolean } => {
    const params: Record<string, unknown> = { limit: limit + 1, offset };
    const where = visible(rootIds, params);
    const held = `f."skippedAt" IS NOT NULL AND f."tagId" IS NULL AND f."scatteredAt" IS NULL`;
    const presses = db
        .prepare(
            `SELECT d."id", count(DISTINCT f."mediaId") AS "items"
               FROM "FaceDecision" d
               JOIN "Face" f ON f."decisionId" = d."id"
               JOIN "Media" m ON m."id" = f."mediaId"
              WHERE d."verdict" = 'later' AND d."undoneAt" IS NULL AND ${held} AND ${where}
              GROUP BY d."id"
              ORDER BY "items" DESC, d."createdAt" DESC, d."id" DESC
              LIMIT :limit OFFSET :offset`
        )
        .all(params) as { id: string; items: number }[];
    const page = presses.slice(0, limit);
    const rowsParams: Record<string, unknown> = {
        ids: JSON.stringify(page.map((press) => press.id)),
    };
    const rowsWhere = visible(rootIds, rowsParams);
    const rows =
        page.length === 0
            ? []
            : (
                  db
                      .prepare(
                          // In the page's order: "at" is the press's place in it.
                          `SELECT DISTINCT f."decisionId", d."createdAt" AS "decidedAt", a."id", a."mediaId",
                              m."kind", m."title", a."bestFaceId", a."faceCount" AS "moments",
                              CAST(p."key" AS INTEGER) AS "at"
                         FROM "Face" f
                         JOIN json_each(:ids) p ON p."value" = f."decisionId"
                         JOIN "FaceDecision" d ON d."id" = f."decisionId"
                         JOIN "FaceAppearance" a ON a."id" = f."appearanceId"
                         JOIN "Media" m ON m."id" = a."mediaId"
                        WHERE ${held} AND ${rowsWhere}
                        ORDER BY "at", "moments" DESC, a."id"`
                      )
                      .all(rowsParams) as (SetAsideRow & { at: number })[]
              ).map(({ at: _at, ...row }) => row);

    return { rows, more: presses.length > limit };
};

/**
 * "Not one person", of people gathered as a new person: their faces taken out of every person and
 * gathering for good — turned away, obscured, or several people. Returns the faces changed.
 */
export const scatterPeople = (faceIds: readonly string[], userId: string): number =>
    db
        .prepare(
            `UPDATE "Face"
                SET "scatteredAt" = CURRENT_TIMESTAMP, "scatteredByUserId" = ?, "decisionId" = ?
              WHERE "id" IN (SELECT value FROM json_each(?)) AND "tagId" IS NULL`
        )
        .run(userId, activeDecision(), JSON.stringify(faceIds)).changes;

/**
 * "Not naming them" ("Later" before 2026-11-11), of people gathered as a new person or a person in
 * an item: set aside, not asked about again — not in New people, not in Suggestions.
 */
export const setAsidePeople = (faceIds: readonly string[], userId: string): number =>
    db
        .prepare(
            `UPDATE "Face"
                SET "skippedAt" = CURRENT_TIMESTAMP, "skippedByUserId" = ?, "decisionId" = ?
              WHERE "id" IN (SELECT value FROM json_each(?)) AND "tagId" IS NULL
                AND "skippedAt" IS NULL`
        )
        .run(userId, activeDecision(), JSON.stringify(faceIds)).changes;

/** The decisions that set these faces aside, each with how many faces it still holds elsewhere. */
export const setAsideDecisions = (
    faceIds: readonly string[]
): { decisionId: string; elsewhere: number }[] =>
    db
        .prepare(
            `SELECT f."decisionId",
                    (SELECT count(*) FROM "Face" o
                      WHERE o."decisionId" = f."decisionId"
                        AND o."id" NOT IN (SELECT value FROM json_each(:ids))) AS "elsewhere"
               FROM "Face" f
              WHERE f."id" IN (SELECT value FROM json_each(:ids))
                AND f."skippedAt" IS NOT NULL AND f."decisionId" IS NOT NULL
              GROUP BY f."decisionId"`
        )
        .all({ ids: JSON.stringify(faceIds) }) as { decisionId: string; elsewhere: number }[];

/**
 * "Ask again", of these faces alone: no longer set aside. What the deciding press holds elsewhere
 * stays its own — as an undo leaves rows a later decision rewrote. Returns the faces changed.
 */
export const unsetAsidePeople = (faceIds: readonly string[]): number =>
    db
        .prepare(
            `UPDATE "Face" SET "skippedAt" = NULL, "skippedByUserId" = NULL, "decisionId" = NULL
              WHERE "id" IN (SELECT value FROM json_each(?)) AND "skippedAt" IS NOT NULL`
        )
        .run(JSON.stringify(faceIds)).changes;
