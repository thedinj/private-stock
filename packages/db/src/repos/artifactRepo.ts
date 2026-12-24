import { randomUUID } from "node:crypto";

import type { COVER_CLEARED_CHANGE, CaptureQuery, CaptureSort } from "@private-stock/core";

import { db } from "../db.js";
import * as changeLogRepo from "./changeLogRepo.js";
import { notHiddenSql } from "./hiddenSql.js";

/**
 * Generated imagery: covers, alternates, user captures, previews, sprite sheets (§9).
 *
 * **Rows hold paths; bytes live on disk.** Sprite sheets for a 200k-item library run to tens
 * of gigabytes — in SQLite that bloats every backup, makes `VACUUM INTO` impractical, and
 * forces reads through the same write-locked file the worker is hammering.
 *
 * The distinction this repo exists to protect is `source`. An `auto` artifact is disposable
 * output that a changed recipe may replace at any time; a `user` artifact is something a
 * person made. Every write here is explicit about which it is producing, so regeneration
 * cannot quietly destroy someone's work.
 */

export type ArtifactKind =
    "cover" | "poster" | "capture" | "preview" | "sprite" | "spriteVtt" | "subtitleVtt";

export type ArtifactSource = "auto" | "user";

export interface ArtifactRow {
    id: string;
    mediaId: string;
    kind: ArtifactKind;
    ordinal: number;
    relPath: string;
    width: number | null;
    height: number | null;
    tileCount: number | null;
    intervalMs: number | null;
    bytes: number | null;
    atMs: number | null;
    source: ArtifactSource;
    createdByUserId: string | null;
    label: string | null;
    generatorVersion: number;
    generatedAt: string;
}

export interface UpsertArtifactInput {
    mediaId: string;
    kind: ArtifactKind;
    ordinal?: number;
    relPath: string;
    width?: number | null;
    height?: number | null;
    tileCount?: number | null;
    intervalMs?: number | null;
    bytes?: number | null;
    atMs?: number | null;
    source?: ArtifactSource;
    createdByUserId?: string | null;
    label?: string | null;
    generatorVersion?: number;
}

const SELECT_COLUMNS = `"id", "mediaId", "kind", "ordinal", "relPath", "width", "height",
                        "tileCount", "intervalMs", "bytes", "atMs", "source",
                        "createdByUserId", "label", "generatorVersion", "generatedAt"`;

/**
 * Insert or replace one artifact, keyed by `(mediaId, kind, ordinal)`.
 *
 * `ON CONFLICT DO UPDATE` rather than delete-then-insert, so the id is stable.
 * `Media.coverArtifactId` points at it, and regenerating a cover someone had chosen must not
 * silently clear their choice by making the row a different one.
 */
export const upsert = (input: UpsertArtifactInput): ArtifactRow =>
    db
        .prepare(
            `INSERT INTO "Artifact"
                ("id", "mediaId", "kind", "ordinal", "relPath", "width", "height", "tileCount",
                 "intervalMs", "bytes", "atMs", "source", "createdByUserId", "label",
                 "generatorVersion", "generatedAt")
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT ("mediaId", "kind", "ordinal") DO UPDATE SET
                "relPath" = excluded."relPath",
                "width" = excluded."width",
                "height" = excluded."height",
                "tileCount" = excluded."tileCount",
                "intervalMs" = excluded."intervalMs",
                "bytes" = excluded."bytes",
                "atMs" = excluded."atMs",
                "source" = excluded."source",
                "createdByUserId" = excluded."createdByUserId",
                "label" = excluded."label",
                "generatorVersion" = excluded."generatorVersion",
                "generatedAt" = CURRENT_TIMESTAMP
             RETURNING ${SELECT_COLUMNS}`
        )
        .get(
            randomUUID(),
            input.mediaId,
            input.kind,
            input.ordinal ?? 0,
            input.relPath,
            input.width ?? null,
            input.height ?? null,
            input.tileCount ?? null,
            input.intervalMs ?? null,
            input.bytes ?? null,
            input.atMs ?? null,
            input.source ?? "auto",
            input.createdByUserId ?? null,
            input.label?.slice(0, 200) ?? null,
            input.generatorVersion ?? 1
        ) as ArtifactRow;

export const findById = (id: string): ArtifactRow | undefined =>
    db.prepare(`SELECT ${SELECT_COLUMNS} FROM "Artifact" WHERE "id" = ?`).get(id) as
        ArtifactRow | undefined;

export const findOne = (
    mediaId: string,
    kind: ArtifactKind,
    ordinal = 0
): ArtifactRow | undefined =>
    db
        .prepare(
            `SELECT ${SELECT_COLUMNS} FROM "Artifact"
              WHERE "mediaId" = ? AND "kind" = ? AND "ordinal" = ?`
        )
        .get(mediaId, kind, ordinal) as ArtifactRow | undefined;

export const listForMedia = (mediaId: string, kinds?: ArtifactKind[]): ArtifactRow[] => {
    if (kinds && kinds.length === 0) {
        return [];
    }

    const kindClause = kinds ? ` AND "kind" IN (${kinds.map(() => "?").join(", ")})` : "";

    return db
        .prepare(
            `SELECT ${SELECT_COLUMNS} FROM "Artifact"
              WHERE "mediaId" = ?${kindClause}
              ORDER BY "kind" ASC, "ordinal" ASC`
        )
        .all(mediaId, ...(kinds ?? [])) as ArtifactRow[];
};

/**
 * Resolve the image that represents this media.
 *
 * `Media.coverArtifactId` wins when it is set, because it is a deliberate choice — possibly
 * of a user capture, possibly of one of the generated alternates. Falling back to the
 * ordinal-0 cover means an item nobody has curated still has a picture.
 */
export const findEffectiveCover = (mediaId: string): ArtifactRow | undefined =>
    db
        .prepare(
            `SELECT a."id", a."mediaId", a."kind", a."ordinal", a."relPath", a."width",
                    a."height", a."tileCount", a."intervalMs", a."bytes", a."atMs", a."source",
                    a."createdByUserId", a."label", a."generatorVersion", a."generatedAt"
               FROM "Media" m
               LEFT JOIN "Artifact" generated ON generated."mediaId" = m."id"
                                             AND generated."kind" = 'cover'
                                             AND generated."ordinal" = 0
               JOIN "Artifact" a ON a."id" = COALESCE(m."coverArtifactId", generated."id")
              WHERE m."id" = ?`
        )
        .get(mediaId) as ArtifactRow | undefined;

/**
 * The cover somebody chose, or null when nobody has.
 *
 * Distinct from `findEffectiveCover`, which always answers with a picture: this answers
 * whether a *decision* has been made. The two are different questions and the difference
 * decides whether a curated choice may be replaced automatically (§13).
 */
export const findChosenCover = (mediaId: string): string | null =>
    (
        db
            .prepare(
                /**
                 * A pointer at the generated cover is not a choice, and reads as none.
                 *
                 * Normalised on the way out as well as on the way in, because rows already
                 * hold one: the strip used to store an explicit pointer when somebody clicked
                 * the generated frame, which looks identical on screen and silently disabled
                 * the first-capture promotion for the life of the item. Answering the question
                 * correctly repairs those without a migration.
                 */
                `SELECT m."coverArtifactId" AS "chosen"
                   FROM "Media" m
                   LEFT JOIN "Artifact" a ON a."id" = m."coverArtifactId"
                  WHERE m."id" = ?
                    AND COALESCE(a."kind" != 'cover' OR a."ordinal" != 0, 1)`
            )
            .get(mediaId) as { chosen: string | null } | undefined
    )?.chosen ?? null;

export interface MissingArtifactRow {
    id: string;
    fileId: string;
}

/**
 * Point a media item at a specific artifact as its cover.
 *
 * Passing `null` reverts to the generated one. The artifact is checked to belong to this
 * media: an id from another item would otherwise be accepted and quietly serve the wrong
 * picture.
 */
export const setCoverArtifact = (mediaId: string, artifactId: string | null): boolean => {
    if (artifactId !== null) {
        const owns = db
            .prepare(`SELECT 1 FROM "Artifact" WHERE "id" = ? AND "mediaId" = ?`)
            .get(artifactId, mediaId);

        if (!owns) {
            return false;
        }
    }

    const result = db
        .prepare(
            `UPDATE "Media"
                SET "coverArtifactId" = ?, "updatedAt" = CURRENT_TIMESTAMP
              WHERE "id" = ?`
        )
        .run(artifactId, mediaId);

    return result.changes > 0;
};

/** The next free ordinal for a kind — how a capture is appended without racing on count(). */
export const nextOrdinal = (mediaId: string, kind: ArtifactKind): number => {
    const row = db
        .prepare(
            `SELECT COALESCE(max("ordinal"), -1) + 1 AS "next"
               FROM "Artifact" WHERE "mediaId" = ? AND "kind" = ?`
        )
        .get(mediaId, kind) as { next: number };

    return row.next;
};

/**
 * Remove an artifact row and return it, so the caller can delete the file it names.
 *
 * Row first, file second, and never the reverse: a row pointing at a missing file renders as
 * a broken image, while a file with no row is invisible and merely wastes space until the
 * next sweep.
 */
export const remove = (id: string): ArtifactRow | undefined => {
    const row = findById(id);

    if (!row) {
        return undefined;
    }

    db.prepare(`DELETE FROM "Artifact" WHERE "id" = ?`).run(id);

    return row;
};

/**
 * Write or clear a capture's caption.
 *
 * `generatedAt` is left alone on purpose: it is the capture's `?v=` version token (§9) and
 * the Captures page's "recently captured" order, and a caption changes neither the picture
 * nor when it was taken. Refuses anything that is not a capture, so a generated frame can
 * never acquire a caption through a stray id.
 */
export const setLabel = (id: string, label: string | null): boolean =>
    db
        .prepare(`UPDATE "Artifact" SET "label" = ? WHERE "id" = ? AND "kind" = 'capture'`)
        .run(label?.slice(0, 200) ?? null, id).changes > 0;

/** A capture as the Captures page lists it: the still, its item, and its grid rendering. */
export interface CaptureSummaryRow extends ArtifactRow {
    mediaTitle: string | null;
    /** The 640px `cover-n` paired with this capture by ordinal, or null when there is none. */
    renderingId: string | null;
    renderingRelPath: string | null;
    renderingGeneratedAt: string | null;
    /** 1 when the item's chosen cover is this capture's rendering. */
    isCover: 1 | null;
}

export interface CaptureScope {
    userId: string;
    /** Null means every root, which is what an administrator is given. */
    accessibleRootIds: string[] | null;
}

const CAPTURE_SORT: Record<CaptureSort, (order: string) => string> = {
    created: (order) => `a."generatedAt" ${order}, a."id" ASC`,
    // Timeline order inside one item whichever way the titles run: §9's rule for the strip.
    title: (order) =>
        `m."title" COLLATE NOCASE ${order}, a."mediaId" ASC, a."atMs" ASC, a."id" ASC`,
    position: (order) => `a."atMs" ${order}, a."id" ASC`,
};

/** What makes an item one this person may be shown: listable, not hidden (§6), within reach. */
const showableItem = (
    scope: CaptureScope,
    mediaIdExpr: string
): { clauses: string[]; params: Record<string, unknown> } => {
    const clauses = [`m."listable" = 1`, notHiddenSql(mediaIdExpr)];
    const params: Record<string, unknown> = { userId: scope.userId };

    if (scope.accessibleRootIds !== null) {
        const names = scope.accessibleRootIds.map((rootId, index) => {
            params[`root${index}`] = rootId;

            return `:root${index}`;
        });

        // An empty list is legal in SQLite and matches nothing, which is what no libraries means.
        clauses.push(`m."listRootId" IN (${names.join(", ")})`);
    }

    return { clauses, params };
};

/**
 * The Captures page's filter: this person's stills, of items that can be listed, in libraries
 * they can still reach.
 *
 * `kind = 'capture'` is written as a literal so `idx_Artifact_capture_owner` qualifies — a
 * partial index is only usable when the query states its condition. `listable` hides items in
 * the trash until they are restored (§10), as `/clips` does.
 */
const buildCaptureSearch = (
    query: Pick<CaptureQuery, "search">,
    scope: CaptureScope
): { where: string; params: Record<string, unknown> } => {
    const item = showableItem(scope, `a."mediaId"`);
    const clauses = [`a."kind" = 'capture'`, `a."createdByUserId" = :userId`, ...item.clauses];
    const { params } = item;

    if (query.search) {
        clauses.push(`(a."label" LIKE :search ESCAPE '\\' OR m."title" LIKE :search ESCAPE '\\')`);
        params.search = `%${query.search.replace(/[\\%_]/g, "\\$&")}%`;
    }

    return { where: `WHERE ${clauses.join(" AND ")}`, params };
};

/** A capture with its item's title and its grid rendering: what the Captures page draws. */
const CAPTURE_SUMMARY = `SELECT a."id", a."mediaId", a."kind", a."ordinal", a."relPath",
                    COALESCE(a."width", m."width") AS "width",
                    COALESCE(a."height", m."height") AS "height",
                    a."tileCount", a."intervalMs", a."bytes", a."atMs", a."source",
                    a."createdByUserId", a."label", a."generatorVersion", a."generatedAt",
                    m."title" AS "mediaTitle",
                    r."id" AS "renderingId",
                    r."relPath" AS "renderingRelPath",
                    r."generatedAt" AS "renderingGeneratedAt",
                    CASE WHEN r."id" IS NOT NULL AND r."id" = m."coverArtifactId"
                         THEN 1 END AS "isCover"
               FROM "Artifact" a
               JOIN "Media" m ON m."id" = a."mediaId"
               -- ordinal 0 is the generator's cover and never a capture's rendering (§9)
               LEFT JOIN "Artifact" r ON a."ordinal" > 0
                                     AND r."mediaId" = a."mediaId"
                                     AND r."kind" = 'cover'
                                     AND r."ordinal" = a."ordinal"`;

export const searchCaptures = (
    query: Pick<CaptureQuery, "search" | "sort" | "limit" | "page">,
    scope: CaptureScope,
    direction: "asc" | "desc"
): CaptureSummaryRow[] => {
    const { where, params } = buildCaptureSearch(query, scope);
    const order = direction === "asc" ? "ASC" : "DESC";

    return db
        .prepare(
            `${CAPTURE_SUMMARY}
              ${where}
              ORDER BY ${CAPTURE_SORT[query.sort](order)}
              LIMIT :limit OFFSET :offset`
        )
        .all({
            ...params,
            limit: query.limit,
            offset: query.page * query.limit,
        }) as CaptureSummaryRow[];
};

export const countCaptures = (query: Pick<CaptureQuery, "search">, scope: CaptureScope): number => {
    const { where, params } = buildCaptureSearch(query, scope);

    return (
        db
            .prepare(
                `SELECT COUNT(*) AS n
                   FROM "Artifact" a JOIN "Media" m ON m."id" = a."mediaId" ${where}`
            )
            .get(params) as { n: number }
    ).n;
};

/**
 * One of this person's stills at random, for the room's jumbotron (§14), or the one already drawn
 * (`keptId`) while it may still be shown.
 *
 * The shuffle reads only the owner's entries in `idx_Artifact_capture_owner`; the items behind
 * them are then tried one at a time until one passes, so a cold NAS pays for a still or two
 * rather than for every item a still was ever taken of. The subquery's `LIMIT -1` keeps its
 * order: without a limit SQLite may drop the ORDER BY of a subquery that is joined.
 */
export const drawCapture = (
    scope: CaptureScope,
    keptId: string | null
): CaptureSummaryRow | null => {
    const { where, params } = buildCaptureSearch({}, scope);
    const find = (id: string) =>
        db.prepare(`${CAPTURE_SUMMARY} ${where} AND a."id" = :id`).get({ ...params, id }) as
            CaptureSummaryRow | undefined;
    const kept = keptId === null ? undefined : find(keptId);

    if (kept) return kept;

    const id = db
        .prepare(
            `SELECT a."id"
               FROM (SELECT "rowid" AS "r" FROM "Artifact"
                      WHERE "kind" = 'capture' AND "createdByUserId" = :userId
                      ORDER BY random() LIMIT -1) pick
              CROSS JOIN "Artifact" a ON a."rowid" = pick."r"
              CROSS JOIN "Media" m ON m."id" = a."mediaId"
              ${where}
              LIMIT 1`
        )
        .pluck()
        .get(params) as string | undefined;

    return id === undefined ? null : (find(id) ?? null);
};

/**
 * Up to `count` of this person's stills at random, for the deck the jumbotron's wall draws from
 * (§14). In the order drawn.
 *
 * The shuffle is `drawCapture`'s: the owner's index entries alone, the items behind them read
 * only until `count` pass.
 */
export const drawCaptures = (scope: CaptureScope, count: number): CaptureSummaryRow[] => {
    const { where, params } = buildCaptureSearch({}, scope);
    const ids = db
        .prepare(
            `SELECT a."id"
               FROM (SELECT "rowid" AS "r" FROM "Artifact"
                      WHERE "kind" = 'capture' AND "createdByUserId" = :userId
                      ORDER BY random() LIMIT -1) pick
              CROSS JOIN "Artifact" a ON a."rowid" = pick."r"
              CROSS JOIN "Media" m ON m."id" = a."mediaId"
              ${where}
              LIMIT :count`
        )
        .pluck()
        .all({ ...params, count }) as string[];

    if (ids.length === 0) return [];

    const order = new Map(ids.map((id, index) => [id, index]));
    const rows = db
        .prepare(`${CAPTURE_SUMMARY} ${where} AND a."id" IN (SELECT value FROM json_each(:ids))`)
        .all({ ...params, ids: JSON.stringify(ids) }) as CaptureSummaryRow[];

    return rows.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
};

/**
 * Which of these stills, dealt earlier to the person who took them, may still be shown, with
 * their films' names as they are now.
 *
 * For the wall (§14), whose pictures were kept when they were dealt: what can have changed since
 * is whether the still exists, whether its film may be shown, and what the film is called. So the
 * still is looked for in its id's index alone, never its row, and nothing is read about the
 * rendering -- the difference between three cold pages a picture and seven (§20). A still whose
 * film was merged into a copy names one that is no longer listable, and is left out.
 */
export const showableCaptures = (
    scope: CaptureScope,
    stills: readonly { id: string; mediaId: string }[]
): { id: string; mediaTitle: string | null }[] => {
    if (stills.length === 0) return [];

    const { clauses, params } = showableItem(scope, `m."id"`);

    return db
        .prepare(
            `SELECT a."id" AS "id", m."title" AS "mediaTitle"
               FROM json_each(:stills) wanted
              CROSS JOIN "Artifact" a ON a."id" = json_extract(wanted."value", '$[0]')
              CROSS JOIN "Media" m ON m."id" = json_extract(wanted."value", '$[1]')
              WHERE ${clauses.join(" AND ")}`
        )
        .all({
            ...params,
            stills: JSON.stringify(stills.map((still) => [still.id, still.mediaId])),
        }) as { id: string; mediaTitle: string | null }[];
};

/**
 * Record that a media item's imagery changed, for the live feed.
 *
 * Kept next to the writes rather than in the job, so an artifact cannot be committed without
 * the grid hearing about it — a thumbnail appearing is the most visible sign the app is
 * working (§13b).
 */
export const recordArtifactChange = (
    mediaId: string,
    rootId: string | null,
    kind: ArtifactKind | typeof COVER_CLEARED_CHANGE
): void => {
    changeLogRepo.record({
        entity: "artifact",
        entityId: mediaId,
        rootId,
        op: "update",
        detail: kind,
    });
};

/**
 * Captures by id, as `searchCaptures` draws them, for the library's merged list (§14e).
 *
 * The ids come from `libraryRepo.smallKeys`, which applied the owner, access and hidden rules;
 * `kind = 'capture'` and `listable` are asked again so a stale id draws nothing.
 */
export const capturesByIds = (ids: string[]): CaptureSummaryRow[] =>
    ids.length === 0
        ? []
        : (db
              .prepare(
                  `${CAPTURE_SUMMARY}
                    WHERE a."id" IN (SELECT value FROM json_each(?))
                      AND a."kind" = 'capture' AND m."listable" = 1`
              )
              .all(JSON.stringify(ids)) as CaptureSummaryRow[]);

export interface SpriteTrackRow {
    mediaId: string;
    relPath: string;
    generatedAt: string | null;
    /** Frames across the item's sheets, or null where a sheet did not record its count. */
    tileCount: number | null;
}

/**
 * Which of these items have a scrubber track, where, and how many frames it indexes (§9): the
 * jumbotron's reels (§14), which draw a film's frames from it and so can only deal one that has
 * enough of them. Probes of the `("mediaId", "kind", "ordinal")` constraint's index per id.
 */
export const spriteTracksFor = (mediaIds: string[]): SpriteTrackRow[] =>
    mediaIds.length === 0
        ? []
        : (db
              .prepare(
                  `SELECT v."mediaId", v."relPath", v."generatedAt",
                          (SELECT SUM(s."tileCount") FROM "Artifact" s
                            WHERE s."mediaId" = v."mediaId" AND s."kind" = 'sprite') AS "tileCount"
                     FROM "Artifact" v
                    WHERE v."mediaId" IN (SELECT value FROM json_each(?))
                      AND v."kind" = 'spriteVtt' AND v."ordinal" = 0`
              )
              .all(JSON.stringify(mediaIds)) as SpriteTrackRow[]);
