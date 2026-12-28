import { randomUUID } from "node:crypto";

import { LEGIBLE_EYES, LEGIBLE_SCORE } from "@private-stock/core";

import { db } from "../db.js";

import { SETTLED_BY_TAG } from "./appearanceRepo.js";
import { activeDecision } from "./faceDecisionRepo.js";

/**
 * The faces each item shows, and what people have said about them (§5f).
 *
 * The worker's `faces` stage writes the rows; a person's decisions are written by the review that
 * comes later. The two meet here: the stage replaces an item's faces when it runs again, and must
 * not lose a decision while doing it.
 */

/** A face as the stage found it. The box is fractions of the picture it was found in. */
export interface FoundFace {
    vectorIndex: number;
    atMs: number | null;
    x: number;
    y: number;
    w: number;
    h: number;
    eyes: number;
    score: number;
}

/**
 * How a decision about a face was made (§5f "Corrections stick"): the face was on screen, the
 * whole item was spoken for, or it was carried to a face nobody saw.
 */
export type DecidedHow = "shown" | "item" | "inferred";

interface FaceRow extends FoundFace {
    id: string;
    tagId: string | null;
    decidedByUserId: string | null;
    decidedAt: string | null;
    decidedHow: DecidedHow | null;
    skippedAt: string | null;
    skippedByUserId: string | null;
    scatteredAt: string | null;
    scatteredByUserId: string | null;
    decisionId: string | null;
}

interface RefusalRow {
    faceId: string;
    tagId: string;
    decidedByUserId: string | null;
    decidedAt: string;
    how: DecidedHow | null;
    decisionId: string | null;
}

type SetAsideRow = Omit<RefusalRow, "how">;

/** How much two boxes are the same box: intersection over union. */
type FaceBox = Pick<FoundFace, "x" | "y" | "w" | "h">;

const overlap = (a: FaceBox, b: FaceBox): number => {
    const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
    const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    const inter = w * h;

    return inter / (a.w * a.h + b.w * b.h - inter);
};

/**
 * Where a face found again is the face somebody decided about: the same moment, and boxes that
 * are mostly the same box. Half is generous enough for a detector's jitter between versions and
 * strict enough that two people side by side are never mistaken for each other.
 */
const SAME_FACE = 0.5;

/**
 * How far apart in time a face found again may be and still be the face decided about. Exactly
 * the same moment used to be required, so anything that moved the sprite's tiles — a longer or
 * shorter interval, a re-made sheet — dropped every decision on the item; and once tags are made
 * by themselves, a dropped refusal is a removed tag coming back. Two seconds is a tile or two at
 * the usual intervals, and the box must still be mostly the same box.
 */
const SAME_MOMENT_MS = 2_000;

const insertFace = (row: Omit<FaceRow, "eyes"> & { eyes: number; mediaId: string }): void => {
    db.prepare(
        `INSERT INTO "Face" ("id", "mediaId", "vectorIndex", "atMs", "x", "y", "w", "h", "eyes",
                             "score", "tagId", "decidedByUserId", "decidedAt", "decidedHow",
                             "skippedAt", "skippedByUserId", "scatteredAt", "scatteredByUserId",
                             "decisionId")
         VALUES (@id, @mediaId, @vectorIndex, @atMs, @x, @y, @w, @h, @eyes,
                 @score, @tagId, @decidedByUserId, @decidedAt, @decidedHow,
                 @skippedAt, @skippedByUserId, @scatteredAt, @scatteredByUserId, @decisionId)`
    ).run(row);
};

const insertRefusal = (row: RefusalRow): void => {
    db.prepare(
        `INSERT OR IGNORE INTO "FaceRefusal"
             ("faceId", "tagId", "decidedByUserId", "decidedAt", "how", "decisionId")
         VALUES (@faceId, @tagId, @decidedByUserId, @decidedAt, @how, @decisionId)`
    ).run(row);
};

const insertSetAside = (row: SetAsideRow): void => {
    db.prepare(
        `INSERT OR IGNORE INTO "FaceSetAside"
             ("faceId", "tagId", "decidedByUserId", "decidedAt", "decisionId")
         VALUES (@faceId, @tagId, @decidedByUserId, @decidedAt, @decisionId)`
    ).run(row);
};

/** Whether face `f` was found by the stage, rather than added by somebody from a frame. */
const FOUND = `NOT EXISTS (SELECT 1 FROM "AddedFace" ad WHERE ad."faceId" = f."id")`;

/** The faces the stage found. One added by hand is not its to replace, nor a copy's to borrow. */
const facesOf = (mediaId: string): FaceRow[] =>
    db
        .prepare(
            `SELECT "id", "vectorIndex", "atMs", "x", "y", "w", "h", "eyes", "score",
                    "tagId", "decidedByUserId", "decidedAt", "decidedHow",
                    "skippedAt", "skippedByUserId", "scatteredAt", "scatteredByUserId", "decisionId"
               FROM "Face" f WHERE "mediaId" = ? AND ${FOUND} ORDER BY "vectorIndex"`
        )
        .all(mediaId) as FaceRow[];

const refusalsOf = (mediaId: string): RefusalRow[] =>
    db
        .prepare(
            `SELECT r."faceId", r."tagId", r."decidedByUserId", r."decidedAt", r."how",
                    r."decisionId"
               FROM "FaceRefusal" r JOIN "Face" f ON f."id" = r."faceId"
              WHERE f."mediaId" = ? AND ${FOUND}`
        )
        .all(mediaId) as RefusalRow[];

const setAsidesOf = (mediaId: string): SetAsideRow[] =>
    db
        .prepare(
            `SELECT s."faceId", s."tagId", s."decidedByUserId", s."decidedAt", s."decisionId"
               FROM "FaceSetAside" s JOIN "Face" f ON f."id" = s."faceId"
              WHERE f."mediaId" = ? AND ${FOUND}`
        )
        .all(mediaId) as SetAsideRow[];

/** Faces somebody added (§5f "A face the scan missed"), of these items or of every one with `null`. */
export const addedFaces = (
    mediaIds: readonly string[] | null
): { id: string; mediaId: string; vectorIndex: number }[] =>
    db
        .prepare(
            `SELECT f."id", f."mediaId", f."vectorIndex"
               FROM "AddedFace" ad JOIN "Face" f ON f."id" = ad."faceId"
              ${mediaIds === null ? "" : `WHERE f."mediaId" IN (SELECT value FROM json_each(?))`}
              ORDER BY f."mediaId", f."vectorIndex"`
        )
        .all(...(mediaIds === null ? [] : [JSON.stringify(mediaIds)])) as {
        id: string;
        mediaId: string;
        vectorIndex: number;
    }[];

/**
 * Adds a face from a frame to an item (§5f "A face the scan missed"), inside the decision that
 * names it; its files are already written under its id. It is its own person from the start, so the
 * item's page shows it at once: the next references run keeps that row and scores it.
 */
export const addFace = (
    face: Omit<FoundFace, "vectorIndex"> & {
        id: string;
        mediaId: string;
        width: number;
        height: number;
    }
): void => {
    db.transaction(() => {
        const { width, height, ...found } = face;
        const appearanceId = randomUUID();
        const vectorIndex = db
            .prepare(`SELECT coalesce(max("vectorIndex"), -1) + 1 FROM "Face" WHERE "mediaId" = ?`)
            .pluck()
            .get(face.mediaId) as number;

        insertFace({
            ...found,
            vectorIndex,
            tagId: null,
            decidedByUserId: null,
            decidedAt: null,
            decidedHow: null,
            skippedAt: null,
            skippedByUserId: null,
            scatteredAt: null,
            scatteredByUserId: null,
            decisionId: null,
        });
        db.prepare(
            `INSERT INTO "AddedFace" ("faceId", "width", "height", "decisionId") VALUES (?, ?, ?, ?)`
        ).run(face.id, width, height, activeDecision());
        db.prepare(
            `INSERT INTO "FaceAppearance" ("id", "mediaId", "faceCount", "bestFaceId", "legible")
             VALUES (?, ?, 1, ?, ?)`
        ).run(
            appearanceId,
            face.mediaId,
            face.id,
            face.eyes >= LEGIBLE_EYES && face.score >= LEGIBLE_SCORE ? 1 : null
        );
        db.prepare(`UPDATE "Face" SET "appearanceId" = ? WHERE "id" = ?`).run(
            appearanceId,
            face.id
        );
    })();
};

/** The face somebody added at this moment in this place, if one was: the same frame asked again. */
export const addedFaceAt = (
    mediaId: string,
    atMs: number | null,
    box: FaceBox
): (ShownFace & { tagId: string | null }) | undefined =>
    (
        db
            .prepare(
                `SELECT f."id", f."mediaId", m."kind", f."atMs", f."x", f."y", f."w", f."h", f."tagId"
                   FROM "AddedFace" ad
                   JOIN "Face" f ON f."id" = ad."faceId"
                   JOIN "Media" m ON m."id" = f."mediaId"
                  WHERE f."mediaId" = ? AND f."atMs" IS ?`
            )
            .all(mediaId, atMs) as (ShownFace & { tagId: string | null })[]
    ).find((face) => overlap(face, box) >= SAME_FACE);

/**
 * Whether a face at this moment of a video was added from the frame there. Its moment is then the
 * frame it is on, unlike a face the stage found, whose moment is its tile's (§9 "What a tile shows").
 */
export const addedAtMoment = (mediaId: string, atMs: number): boolean =>
    db
        .prepare(
            `SELECT 1 FROM "AddedFace" ad JOIN "Face" f ON f."id" = ad."faceId"
              WHERE f."mediaId" = ? AND f."atMs" = ? LIMIT 1`
        )
        .get(mediaId, atMs) !== undefined;

/** An added face's own picture: its size and age. Undefined for a face the stage found. */
export const addedPicture = (
    faceId: string
): { width: number; height: number; createdAt: string } | undefined =>
    db
        .prepare(`SELECT "width", "height", "createdAt" FROM "AddedFace" WHERE "faceId" = ?`)
        .get(faceId) as { width: number; height: number; createdAt: string } | undefined;

/** When this item's added face was added, if the viewer can see the item: what serves its picture. */
export const visibleAddedFace = (
    mediaId: string,
    faceId: string,
    rootIds: readonly string[]
): { createdAt: string } | undefined => {
    const params: Record<string, unknown> = { mediaId, faceId };
    const where = visible(rootIds, params);

    return db
        .prepare(
            `SELECT ad."createdAt" FROM "AddedFace" ad
               JOIN "Face" f ON f."id" = ad."faceId"
               JOIN "Media" m ON m."id" = f."mediaId"
              WHERE ad."faceId" = :faceId AND f."mediaId" = :mediaId AND ${where}`
        )
        .get(params) as { createdAt: string } | undefined;
};

/**
 * An item's faces, replaced by what the stage found this time.
 *
 * What people said is carried across: each decided face's confirmation, refusals, "can't tell"
 * and setting aside move to the new face at the nearest moment, within `SAME_MOMENT_MS`, whose box is mostly the
 * same box (`SAME_FACE`). A decided face with
 * no such successor — the detector no longer finds it, or it fell out of the twelve kept — takes
 * its decision with it; the review will ask again, which is the honest outcome.
 *
 * A face somebody added stays as it is, decisions and all, and its index moves to follow the faces
 * found this time (`addFace`).
 *
 * One transaction, so a reader never sees the item with no faces, or with both sets.
 */
export const replaceForMedia = (mediaId: string, faces: readonly FoundFace[]): void => {
    db.transaction(() => {
        const old = facesOf(mediaId);
        const refusals = refusalsOf(mediaId);
        const setAsides = setAsidesOf(mediaId);
        const decided = old.filter(
            (face) =>
                face.tagId !== null ||
                face.skippedAt !== null ||
                face.scatteredAt !== null ||
                refusals.some((r) => r.faceId === face.id) ||
                setAsides.some((s) => s.faceId === face.id)
        );

        db.prepare(`DELETE FROM "Face" AS f WHERE "mediaId" = ? AND ${FOUND}`).run(mediaId);

        // Out of the way of the indexes the faces found this time take, then after them.
        const added = addedFaces([mediaId]);
        const move = db.prepare(`UPDATE "Face" SET "vectorIndex" = ? WHERE "id" = ?`);

        added.forEach((face, i) => move.run(-1 - i, face.id));
        added.forEach((face, i) => move.run(faces.length + i, face.id));

        const fresh = faces.map((face) => ({ ...face, id: randomUUID() }));
        const successor = new Map<string, (typeof fresh)[number]>();

        for (const face of decided) {
            let best: (typeof fresh)[number] | null = null;
            let bestOverlap = SAME_FACE;

            let bestGap = Infinity;

            for (const candidate of fresh) {
                const gap =
                    candidate.atMs === null || face.atMs === null
                        ? candidate.atMs === face.atMs
                            ? 0
                            : Infinity
                        : Math.abs(candidate.atMs - face.atMs);

                if (gap > SAME_MOMENT_MS) continue;

                const o = overlap(face, candidate);

                // The nearest moment first, then the most overlap: a shifted tile is still the
                // same face; two faces at one moment are told apart by where they are.
                if (o >= SAME_FACE && (gap < bestGap || (gap === bestGap && o >= bestOverlap))) {
                    best = candidate;
                    bestOverlap = o;
                    bestGap = gap;
                }
            }

            if (best) successor.set(face.id, best);
        }

        const inherited = new Map<string, FaceRow>();

        for (const [oldId, face] of successor) {
            const was = decided.find((d) => d.id === oldId)!;

            if (was.tagId !== null || was.skippedAt !== null || was.scatteredAt !== null) {
                inherited.set(face.id, was);
            }
        }

        for (const face of fresh) {
            const was = inherited.get(face.id);

            insertFace({
                ...face,
                mediaId,
                tagId: was?.tagId ?? null,
                decidedByUserId: was?.decidedByUserId ?? null,
                decidedAt: was?.decidedAt ?? null,
                decidedHow: was?.decidedHow ?? null,
                skippedAt: was?.skippedAt ?? null,
                skippedByUserId: was?.skippedByUserId ?? null,
                scatteredAt: was?.scatteredAt ?? null,
                scatteredByUserId: was?.scatteredByUserId ?? null,
                decisionId: was?.decisionId ?? null,
            });
        }

        for (const refusal of refusals) {
            const face = successor.get(refusal.faceId);

            if (face) insertRefusal({ ...refusal, faceId: face.id });
        }

        for (const setAside of setAsides) {
            const face = successor.get(setAside.faceId);

            if (face) insertSetAside({ ...setAside, faceId: face.id });
        }
    })();
};

/**
 * An identical copy's faces are this item's faces (§10f): its rows copied with fresh ids, the
 * vectors file borrowed beside them. Decisions come too — the same file shows the same people —
 * merged with whatever was decided about this item's own faces before.
 *
 * Returns how many faces the twin had; zero means there was nothing to borrow.
 */
export const copyFromTwin = (fromMediaId: string, toMediaId: string): number => {
    const faces = facesOf(fromMediaId);

    if (faces.length === 0) {
        return 0;
    }

    db.transaction(() => {
        replaceForMedia(toMediaId, faces);

        // The twin's own decisions, onto the copies just made: same index, same face.
        const copies = new Map(facesOf(toMediaId).map((face) => [face.vectorIndex, face.id]));

        for (const face of faces) {
            const copy = copies.get(face.vectorIndex)!;

            if (face.tagId !== null) {
                // Not across rooms (§21): a twin in another room keeps its faces unnamed, since
                // the name is the other room's.
                db.prepare(
                    `UPDATE "Face"
                        SET "tagId" = :tagId, "decidedByUserId" = :by, "decidedAt" = :at,
                            "decidedHow" = :how, "decisionId" = :decision
                      WHERE "id" = :copy AND "tagId" IS NULL
                        AND NOT EXISTS (
                            SELECT 1 FROM "Media" m
                              JOIN "MediaRoot" r ON r."id" = m."listRootId"
                              JOIN "Tag" t ON t."id" = :tagId
                             WHERE m."id" = "Face"."mediaId" AND r."domain" <> t."domain")`
                ).run({
                    tagId: face.tagId,
                    by: face.decidedByUserId,
                    at: face.decidedAt,
                    how: face.decidedHow,
                    decision: face.decisionId,
                    copy,
                });
            }

            if (face.skippedAt !== null) {
                db.prepare(
                    `UPDATE "Face" SET "skippedAt" = ?, "skippedByUserId" = ?,
                            "decisionId" = coalesce("decisionId", ?)
                      WHERE "id" = ? AND "skippedAt" IS NULL`
                ).run(face.skippedAt, face.skippedByUserId, face.decisionId, copy);
            }

            if (face.scatteredAt !== null) {
                db.prepare(
                    `UPDATE "Face" SET "scatteredAt" = ?, "scatteredByUserId" = ?,
                            "decisionId" = coalesce("decisionId", ?)
                      WHERE "id" = ? AND "scatteredAt" IS NULL`
                ).run(face.scatteredAt, face.scatteredByUserId, face.decisionId, copy);
            }
        }

        for (const refusal of refusalsOf(fromMediaId)) {
            const index = faces.find((face) => face.id === refusal.faceId)!.vectorIndex;

            insertRefusal({ ...refusal, faceId: copies.get(index)! });
        }

        for (const setAside of setAsidesOf(fromMediaId)) {
            const index = faces.find((face) => face.id === setAside.faceId)!.vectorIndex;

            insertSetAside({ ...setAside, faceId: copies.get(index)! });
        }
    })();

    return faces.length;
};

/** A face as a performer's page shows it: where, so it can be cropped, and on what. */
export interface ShownFace {
    id: string;
    mediaId: string;
    kind: "video" | "image";
    atMs: number | null;
    x: number;
    y: number;
    w: number;
    h: number;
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
 * When a video first shows a face at least this large and this sure, or null (§21 "Where a room
 * looks first"). Read through the item's at most a dozen faces by the `(mediaId, vectorIndex)`
 * key; a photograph's faces have no moment and are never the answer.
 */
export const firstFaceAt = (mediaId: string, minEyes: number, minScore: number): number | null =>
    (
        db
            .prepare(
                `SELECT min("atMs") AS "atMs" FROM "Face"
                  WHERE "mediaId" = ? AND "atMs" IS NOT NULL AND "eyes" >= ? AND "score" >= ?`
            )
            .get(mediaId, minEyes, minScore) as { atMs: number | null }
    ).atMs;

/** Faces as a list shows them, by id. */
export const shownFaces = (faceIds: readonly string[]): ShownFace[] =>
    db
        .prepare(
            `SELECT f."id", f."mediaId", m."kind", f."atMs", f."x", f."y", f."w", f."h"
               FROM "Face" f JOIN "Media" m ON m."id" = f."mediaId"
              WHERE f."id" IN (SELECT value FROM json_each(?))`
        )
        .all(JSON.stringify(faceIds)) as ShownFace[];

/** Where these faces' vectors are (§5f "Elsewhere"): what a search from stored faces reads. */
export const vectorRefs = (
    faceIds: readonly string[]
): { mediaId: string; vectorIndex: number }[] =>
    db
        .prepare(
            `SELECT f."mediaId", f."vectorIndex" FROM "Face" f
              WHERE f."id" IN (SELECT value FROM json_each(?))
              ORDER BY f."mediaId", f."vectorIndex"`
        )
        .all(JSON.stringify(faceIds)) as { mediaId: string; vectorIndex: number }[];

/**
 * Faces as a list shows them, by where their vectors are (§5f "Who is this?"): what a search of the
 * library's faces found, with who each is confirmed as and which person in its item it is. A face
 * gone since is left out.
 */
export const shownFacesAt = (
    at: readonly { mediaId: string; vectorIndex: number }[]
): (ShownFace & { vectorIndex: number; tagId: string | null; appearanceId: string | null })[] =>
    db
        .prepare(
            `SELECT f."id", f."mediaId", m."kind", f."atMs", f."x", f."y", f."w", f."h",
                    f."vectorIndex", f."tagId", f."appearanceId"
               FROM json_each(?) j
               JOIN "Face" f ON f."mediaId" = json_extract(j.value, '$.mediaId')
                            AND f."vectorIndex" = json_extract(j.value, '$.vectorIndex')
               JOIN "Media" m ON m."id" = f."mediaId"`
        )
        .all(JSON.stringify(at)) as (ShownFace & {
        vectorIndex: number;
        tagId: string | null;
        appearanceId: string | null;
    })[];

/**
 * A performer's face from a few of their items, to set beside one that may be them (§5f
 * "Suggestions"): the largest, surest face confirmed as them on each item, the best items first.
 * `confirmed` false when nobody has confirmed one, and these are instead the person most like
 * them on items tagged with them -- what their reference rests on then, and less certain.
 */
export const comparisonFaces = (
    tagId: string,
    rootIds: readonly string[],
    limit: number
): { faces: ShownFace[]; confirmed: boolean } => {
    const params: Record<string, unknown> = { tagId, limit };
    const where = visible(rootIds, params);
    const confirmed = db
        .prepare(
            `SELECT "id", "mediaId", "kind", "atMs", "x", "y", "w", "h" FROM (
                 SELECT f."id", f."mediaId", m."kind", f."atMs", f."x", f."y", f."w", f."h",
                        f."h" * f."score" AS "size",
                        row_number() OVER (PARTITION BY f."mediaId"
                                           ORDER BY f."h" * f."score" DESC, f."id") AS "n"
                   FROM "Face" f JOIN "Media" m ON m."id" = f."mediaId"
                  WHERE f."tagId" = :tagId AND ${where}
             ) WHERE "n" = 1 ORDER BY "size" DESC LIMIT :limit`
        )
        .all(params) as ShownFace[];

    if (confirmed.length > 0) {
        return { faces: confirmed, confirmed: true };
    }

    const guessed = db
        .prepare(
            `SELECT f."id", f."mediaId", m."kind", f."atMs", f."x", f."y", f."w", f."h"
               FROM "FaceAppearance" p
               JOIN "Face" f ON f."id" = p."bestFaceId"
               JOIN "Media" m ON m."id" = p."mediaId"
              WHERE p."matchTagId" = :tagId AND ${where}
                AND EXISTS (SELECT 1 FROM "MediaTag" mt
                             WHERE mt."mediaId" = p."mediaId" AND mt."tagId" = :tagId
                               AND mt."userId" IS NULL)
                AND NOT EXISTS (SELECT 1 FROM "FaceRefusal" r
                                 WHERE r."faceId" = f."id" AND r."tagId" = :tagId)
              ORDER BY p."score" DESC LIMIT :limit`
        )
        .all(params) as ShownFace[];

    return { faces: guessed, confirmed: false };
};

/** When a performer was said to have no single face (§5f), if they were. */
export const noSingleFace = (tagId: string): { decidedAt: string } | undefined =>
    db.prepare(`SELECT "decidedAt" FROM "PerformerNoFace" WHERE "tagId" = ?`).get(tagId) as
        { decidedAt: string } | undefined;

/** Say a performer has no single face, or take it back. */
export const setNoSingleFace = (tagId: string, noFace: boolean, userId: string): void => {
    if (noFace) {
        db.prepare(
            `INSERT OR IGNORE INTO "PerformerNoFace" ("tagId", "decidedByUserId") VALUES (?, ?)`
        ).run(tagId, userId);
    } else {
        db.prepare(`DELETE FROM "PerformerNoFace" WHERE "tagId" = ?`).run(tagId);
    }
};

/**
 * What changed since the references run last looked (§5f "Only what changed"): the items whose
 * faces must be gathered again and the performers whose reference may have moved, as the
 * `FaceStale` triggers recorded them. Taken -- read and cleared in one transaction -- so a change
 * made while the run works is left for the next one.
 */
export const takeStale = (): { tags: string[]; items: string[] } =>
    db
        .transaction(() => {
            const rows = db.prepare(`SELECT "kind", "id" FROM "FaceStale"`).all() as {
                kind: "tag" | "item";
                id: string;
            }[];

            db.prepare(`DELETE FROM "FaceStale"`).run();

            return {
                tags: rows.filter((row) => row.kind === "tag").map((row) => row.id),
                items: rows.filter((row) => row.kind === "item").map((row) => row.id),
            };
        })
        .immediate();

/** A filter to these tags, or none for every tag: `null` is the whole library. */
const onlyTags = (column: string, tagIds: readonly string[] | null): string =>
    tagIds === null ? "" : `AND ${column} IN (SELECT value FROM json_each(:tagIds))`;

const tagParams = (tagIds: readonly string[] | null): Record<string, unknown> =>
    tagIds === null ? {} : { tagIds: JSON.stringify(tagIds) };

/**
 * Every face a person confirmed as a library performer -- of these performers, or of all of them
 * with `null`: what references are built from first. In a fixed order, so a reference built from
 * the same faces comes out the same, bit for bit, however many performers were read beside it.
 */
export const confirmedFaceRefs = (
    tagIds: readonly string[] | null
): {
    tagId: string;
    mediaId: string;
    vectorIndex: number;
    /** The performer's room (§21): only its items' people are scored against them. */
    domain: string;
}[] =>
    db
        .prepare(
            `SELECT f."tagId", f."mediaId", f."vectorIndex", t."domain"
               FROM "Face" f JOIN "Tag" t ON t."id" = f."tagId"
              WHERE t."kind" = 'performer' AND t."ownerId" IS NULL ${onlyTags(`f."tagId"`, tagIds)}
                AND NOT EXISTS (SELECT 1 FROM "PerformerNoFace" nf WHERE nf."tagId" = t."id")
              ORDER BY f."tagId", f."mediaId", f."vectorIndex"`
        )
        .all(tagParams(tagIds)) as {
        tagId: string;
        mediaId: string;
        vectorIndex: number;
        domain: string;
    }[];

/**
 * The faces on items carrying each library performer -- these, or all with `null` -- not refused
 * for them: what the face their items share is looked for in. Tags a person made, read or matched
 * — never one made by itself from a face (`source = 'ai'`), or a reference would vouch for itself.
 * At most `perTag` items each, newest first: the search is the square of their faces. In a fixed
 * order, as `confirmedFaceRefs` is.
 */
export const taggedFaceRefs = (
    perTag: number,
    tagIds: readonly string[] | null
): { tagId: string; faceId: string; mediaId: string; vectorIndex: number; domain: string }[] =>
    db
        .prepare(
            `SELECT x."tagId", f."id" AS "faceId", f."mediaId", f."vectorIndex", x."domain"
               FROM (
                 SELECT mt."tagId", mt."mediaId", t."domain",
                        row_number() OVER (PARTITION BY mt."tagId" ORDER BY mt."createdAt" DESC) AS "n"
                   FROM "MediaTag" mt
                   JOIN "Tag" t ON t."id" = mt."tagId" AND t."kind" = 'performer' AND t."ownerId" IS NULL
                   JOIN "Media" m ON m."id" = mt."mediaId" AND m."listable" = 1
                  WHERE mt."userId" IS NULL AND mt."source" <> 'ai' ${onlyTags(`mt."tagId"`, tagIds)}
                    AND NOT EXISTS (SELECT 1 FROM "PerformerNoFace" nf WHERE nf."tagId" = t."id")
                    AND EXISTS (SELECT 1 FROM "Face" f WHERE f."mediaId" = mt."mediaId")
               ) x
               JOIN "Face" f ON f."mediaId" = x."mediaId"
              WHERE x."n" <= :perTag AND f."scatteredAt" IS NULL
                AND NOT EXISTS (SELECT 1 FROM "FaceRefusal" r
                                 WHERE r."faceId" = f."id" AND r."tagId" = x."tagId")
              ORDER BY x."tagId", f."mediaId", f."vectorIndex"`
        )
        .all({ perTag, ...tagParams(tagIds) }) as {
        tagId: string;
        faceId: string;
        mediaId: string;
        vectorIndex: number;
        domain: string;
    }[];

/** The library performers on these items: whose shared face may move when the items' faces do. */
export const performersOn = (mediaIds: readonly string[]): string[] =>
    db
        .prepare(
            `SELECT DISTINCT mt."tagId"
               FROM "MediaTag" mt JOIN "Tag" t ON t."id" = mt."tagId" AND t."kind" = 'performer'
              WHERE mt."mediaId" IN (SELECT value FROM json_each(?)) AND mt."userId" IS NULL`
        )
        .pluck()
        .all(JSON.stringify(mediaIds)) as string[];

/** A performer's reference, as the table keeps what it was built from. */
export interface AnchorRow {
    tagId: string;
    items: number;
    confirmedItems: number;
    sharedItems: number;
}

/** Every reference as the table has it: what a run that starts afresh compares its own to. */
export const anchorRows = (): AnchorRow[] =>
    db
        .prepare(`SELECT "tagId", "items", "confirmedItems", "sharedItems" FROM "FaceAnchor"`)
        .all() as AnchorRow[];

/**
 * The references that changed, written, and those that went, removed. A performer deleted while
 * the run worked is skipped rather than failing the write; the deletion marked them stale.
 */
export const writeAnchors = (changed: readonly AnchorRow[], removed: readonly string[]): void => {
    const upsert = db.prepare(
        `INSERT INTO "FaceAnchor" ("tagId", "items", "confirmedItems", "sharedItems")
         SELECT @tagId, @items, @confirmedItems, @sharedItems
          WHERE EXISTS (SELECT 1 FROM "Tag" WHERE "id" = @tagId)
         ON CONFLICT ("tagId") DO UPDATE
            SET "items" = excluded."items", "confirmedItems" = excluded."confirmedItems",
                "sharedItems" = excluded."sharedItems", "updatedAt" = CURRENT_TIMESTAMP`
    );
    const remove = db.prepare(`DELETE FROM "FaceAnchor" WHERE "tagId" = ?`);

    db.transaction(() => {
        for (const tagId of removed) remove.run(tagId);
        for (const row of changed) upsert.run(row);
    })();
};

/** A performer's reference, if they have one. */
export const anchorOf = (tagId: string): AnchorRow | undefined =>
    db
        .prepare(
            `SELECT "tagId", "items", "confirmedItems", "sharedItems" FROM "FaceAnchor"
              WHERE "tagId" = ?`
        )
        .get(tagId) as AnchorRow | undefined;

/**
 * Every face confirmed as the performer, or settled as them by a tag (§5f), on items this viewer
 * can see — every moment, not one an item — a page at a time, with how many there are: what their picture is chosen from (§6 "A
 * tag's picture"). Photographs' faces first, because a photograph is nearly always sharper than
 * a frame of a video; within each, sharpest and surest first -- the face's height in its
 * source's pixels, so a large face in a small video no longer leads a smaller one in a 4K
 * video (§6 "How sharp a picture is").
 */
export const everyFaceOf = (
    tagId: string,
    rootIds: readonly string[],
    limit: number,
    offset: number
): { faces: ShownFace[]; total: number } => {
    const params: Record<string, unknown> = { tagId, limit, offset };
    const where = visible(rootIds, params);
    // What the order needs of each face, once, and the rows of the page alone after it. Joined back
    // to `Face` by id before it was sorted, 1,120 faces were 2,400 pages, twice (2026-12-28).
    const theirs = `WITH "theirs" AS MATERIALIZED (
            SELECT rowid AS "face", "mediaId", "h", "score" FROM "Face" WHERE "tagId" = :tagId
            UNION
            SELECT t.rowid, t."mediaId", t."h", t."score" FROM "FaceAppearance" a
              JOIN "Face" t ON t."appearanceId" = a."id"
             WHERE a."matchTagId" = :tagId AND ${SETTLED_BY_TAG})`;
    const from = `FROM "theirs" CROSS JOIN "Media" m ON m."id" = "theirs"."mediaId"
                  WHERE ${where}`;

    return {
        faces: db
            .prepare(
                `${theirs}, "page" AS MATERIALIZED (
                     SELECT "face", m."kind",
                            "h" * coalesce(m."height", 0) * "score" AS "size"
                       ${from}
                      ORDER BY m."kind" = 'image' DESC, "size" DESC, "face"
                      LIMIT :limit OFFSET :offset)
                 SELECT f."id", f."mediaId", p."kind", f."atMs", f."x", f."y", f."w", f."h"
                   FROM "page" p CROSS JOIN "Face" f ON f.rowid = p."face"
                  ORDER BY p."kind" = 'image' DESC, p."size" DESC, p."face"`
            )
            .all(params) as ShownFace[],
        total: (
            db.prepare(`${theirs} SELECT count(*) AS "n" ${from}`).get({
                tagId,
                ...Object.fromEntries(rootIds.map((id, i) => [`root${i}`, id])),
            }) as {
                n: number;
            }
        ).n,
    };
};

/** A face the automatic picture might be cut around, with the file it is in. */
export interface PictureCandidate {
    tagId: string;
    mediaId: string;
    kind: "video" | "image";
    atMs: number | null;
    x: number;
    y: number;
    w: number;
    h: number;
    score: number;
    fileId: string;
    /**
     * How good a source of their picture it is (§6 "A tag's picture"): 1, a confirmed face that
     * clears the bars; 2, a face their automatic tag rests on that clears them; 3, a confirmed
     * face that does not, cut at a smaller size; 4, on an item tagged with them, the person who
     * looks most like them, nobody having said so -- for a performer with no face of their own.
     */
    tier: 1 | 2 | 3 | 4;
}

/**
 * For every library performer, the faces most worth a picture, best tier first and, within a
 * tier, largest and surest first: one an item, at most `perTier` a tier. On items anybody can
 * see — not in the trash.
 *
 * The bars are at least `minScore` sure and filling at least `minShare` of the frame's height.
 * A confirmed face is one a person said is them. A face an automatic tag rests on counts while
 * that tag stands -- applied and not taken back, or checked as right, and still on the item -- and the face itself was
 * not refused for them. Whether one is large enough in the original is known only once the frame
 * is read, so a few are offered in case the first is not.
 *
 * The last tier is a guess, for a performer nobody has confirmed a face of: on an item the library
 * tags with them, the person matched to them at least `matchLine` (§5f "A person in a video"),
 * whose face is not confirmed as somebody else nor refused for them.
 */
export const pictureCandidates = (
    minScore: number,
    minShare: number,
    perTier: number,
    matchLine: number
): PictureCandidate[] =>
    db
        .prepare(
            `WITH "faces" AS (
                 SELECT f."id", f."tagId", f."mediaId", f."atMs", f."x", f."y", f."w", f."h",
                        f."score",
                        CASE WHEN f."score" >= :minScore AND f."h" >= :minShare THEN 1 ELSE 3 END
                            AS "tier"
                   FROM "Face" f
                  WHERE f."tagId" IS NOT NULL
                 UNION ALL
                 SELECT f."id", a."tagId", f."mediaId", f."atMs", f."x", f."y", f."w", f."h",
                        f."score", 2
                   FROM "FaceAutoTag" a JOIN "Face" f ON f."id" = a."faceId"
                  WHERE a."state" IN ('applied', 'right') AND f."tagId" IS NULL
                    AND f."score" >= :minScore AND f."h" >= :minShare
                    -- An undo takes the tag off without marking it taken back.
                    AND EXISTS (SELECT 1 FROM "MediaTag" mt
                                 WHERE mt."mediaId" = a."mediaId" AND mt."tagId" = a."tagId"
                                   AND mt."userId" IS NULL)
                    AND NOT EXISTS (SELECT 1 FROM "FaceRefusal" r
                                     WHERE r."faceId" = f."id" AND r."tagId" = a."tagId")
                 UNION ALL
                 SELECT f."id", p."matchTagId", f."mediaId", f."atMs", f."x", f."y", f."w", f."h",
                        f."score", 4
                   FROM "FaceAppearance" p JOIN "Face" f ON f."id" = p."bestFaceId"
                  WHERE p."matchTagId" IS NOT NULL AND p."score" >= :matchLine
                    AND f."tagId" IS NULL
                    AND EXISTS (SELECT 1 FROM "MediaTag" mt
                                 WHERE mt."mediaId" = p."mediaId" AND mt."tagId" = p."matchTagId"
                                   AND mt."userId" IS NULL)
                    AND NOT EXISTS (SELECT 1 FROM "FaceRefusal" r
                                     WHERE r."faceId" = f."id" AND r."tagId" = p."matchTagId")
             )
             SELECT "tagId", "mediaId", "kind", "atMs", "x", "y", "w", "h", "score", "fileId",
                    "tier"
               FROM (
                 SELECT f."tagId", f."mediaId", m."kind", f."atMs", f."x", f."y", f."w", f."h",
                        f."score", f."tier", fl."fileId",
                        row_number() OVER (PARTITION BY f."tagId", f."tier"
                                           ORDER BY f."h" * f."score" DESC, f."id") AS "n"
                   FROM (
                     SELECT *, row_number() OVER (PARTITION BY "tagId", "tier", "mediaId"
                                                  ORDER BY "h" * "score" DESC, "id") AS "inItem"
                       FROM "faces"
                   ) f
                   JOIN "Tag" t ON t."id" = f."tagId" AND t."kind" = 'performer'
                               AND t."ownerId" IS NULL
                   JOIN "Media" m ON m."id" = f."mediaId" AND m."listable" = 1
                   JOIN "MediaFileLink" fl ON fl."mediaId" = m."id" AND fl."role" = 'original'
                  WHERE f."inItem" = 1
             ) WHERE "n" <= :perTier
              ORDER BY "tagId", "tier", "n"`
        )
        .all({ minScore, minShare, perTier, matchLine }) as PictureCandidate[];

/**
 * "Not them", said of whole items: every face on them refused for the performer. What taking a
 * performer off an item by hand means (§5f "Corrections stick"). Returns the faces refused.
 */
export const refuseOnItems = (mediaIds: readonly string[], tagId: string, userId: string): number =>
    db
        .prepare(
            `INSERT OR IGNORE INTO "FaceRefusal" ("faceId", "tagId", "decidedByUserId", "how", "decisionId")
             SELECT "id", ?, ?, 'item', ? FROM "Face" WHERE "mediaId" IN (SELECT value FROM json_each(?))`
        )
        .run(tagId, userId, activeDecision(), JSON.stringify(mediaIds)).changes;
