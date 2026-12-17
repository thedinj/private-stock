import { randomUUID } from "node:crypto";

import {
    keepReviewed,
    normalizeText,
    type OcrReader,
    type OcrReviewAction,
    type OcrReviewState,
    type OcrStatus,
    type ReconciledText,
    type TextBox,
} from "@private-stock/core";

import { db } from "../db.js";

/**
 * Text read out of the picture (§5d).
 *
 * The reconciler writes an item's *machine* findings wholesale: a run examines frames and
 * elects strings from what they said, so it has no way to merge its answer into an older one.
 * Two runs at different sampling densities would otherwise leave the item holding both, and
 * the occurrence counts — the whole argument for believing a finding — would be comparing
 * against different denominators. Re-running OCR is a correction, not an addition.
 *
 * What a person has reviewed is not the reconciler's to replace (§5d "Reviewing what was
 * read"). A confirmed, corrected or dismissed finding survives every re-run, and the run drops
 * its own readings of the same string rather than adding them back beside it.
 */

/**
 * A stored finding.
 *
 * Deliberately not `ReconciledText & { id }`: a stored finding may have come from a still,
 * which has no moment, so the timestamps are nullable here — flattening a missing one to zero
 * would claim the text appeared at the start of a timeline the item does not have. The box is
 * nullable for the same reason: nothing guarantees one was recorded.
 */
export interface MediaTextRow extends Omit<ReconciledText, "firstAtMs" | "lastAtMs" | "box"> {
    id: string;
    mediaId: string;
    firstAtMs: number | null;
    lastAtMs: number | null;
    box: TextBox | null;
    reviewState: OcrReviewState | null;
    originalText: string | null;
    reviewedByUserId: string | null;
    reviewedAt: string | null;
    /** Which engine read it (§5d "A second reading on the desktop"). */
    reader: OcrReader;
}

interface StoredRow {
    id: string;
    mediaId: string;
    text: string;
    textNorm: string;
    firstAtMs: number | null;
    lastAtMs: number | null;
    confidence: number;
    occurrences: number;
    stability: number;
    boxX: number | null;
    boxY: number | null;
    boxW: number | null;
    boxH: number | null;
    reviewState: OcrReviewState | null;
    originalText: string | null;
    reviewedByUserId: string | null;
    reviewedAt: string | null;
    reader: OcrReader;
}

const SELECT_COLUMNS = `"id", "mediaId", "text", "textNorm", "firstAtMs", "lastAtMs",
                        "confidence", "occurrences", "stability",
                        "boxX", "boxY", "boxW", "boxH",
                        "reviewState", "originalText", "reviewedByUserId", "reviewedAt", "reader"`;

const toRow = (stored: StoredRow): MediaTextRow => ({
    id: stored.id,
    mediaId: stored.mediaId,
    text: stored.text,
    textNorm: stored.textNorm,
    firstAtMs: stored.firstAtMs,
    lastAtMs: stored.lastAtMs,
    confidence: stored.confidence,
    occurrences: stored.occurrences,
    stability: stored.stability,
    box:
        stored.boxX === null || stored.boxY === null || stored.boxW === null || stored.boxH === null
            ? null
            : { x: stored.boxX, y: stored.boxY, w: stored.boxW, h: stored.boxH },
    reviewState: stored.reviewState,
    originalText: stored.originalText,
    reviewedByUserId: stored.reviewedByUserId,
    reviewedAt: stored.reviewedAt,
    reader: stored.reader,
});

/**
 * Rows in a status. `all` includes dismissed ones, because a reviewer has to be able to find
 * what they dismissed in order to undo it.
 */
const STATUS_PREDICATE: Record<OcrStatus, string> = {
    unreviewed: `"reviewState" IS NULL`,
    confirmed: `"reviewState" = 'confirmed'`,
    edited: `"reviewState" = 'edited'`,
    dismissed: `"reviewState" = 'dismissed'`,
    all: `1`,
};

/** Ordered by stability: a string on most of the frames is the item's identity. */
const ITEM_ORDER = `ORDER BY "stability" DESC, "confidence" DESC, "text" ASC`;

/**
 * An item's findings, strongest first.
 *
 * Dismissed findings are left out unless asked for. Everything that *uses* the text — the
 * details panel, the search index — must behave as if a dismissed string had never been read;
 * only the review surfaces show them, so they can be restored.
 */
export const listForMedia = (
    mediaId: string,
    options: { includeDismissed?: boolean } = {}
): MediaTextRow[] =>
    (
        db
            .prepare(
                `SELECT ${SELECT_COLUMNS} FROM "MediaText"
                  WHERE "mediaId" = ?
                    ${options.includeDismissed ? "" : `AND "reviewState" IS NOT 'dismissed'`}
                  ${ITEM_ORDER}`
            )
            .all(mediaId) as StoredRow[]
    ).map(toRow);

/**
 * Findings for many items at once: a page of the review list.
 *
 * `status` and `textNorm` narrow it the way the page is narrowed, so an item listed under one
 * string shows that string's findings rather than everything it says.
 */
export const listForMediaIds = (
    mediaIds: string[],
    options: { status?: OcrStatus; textNorm?: string } = {}
): MediaTextRow[] => {
    if (mediaIds.length === 0) {
        return [];
    }

    const textClause = options.textNorm === undefined ? "" : `AND "textNorm" = ?`;

    return (
        db
            .prepare(
                `SELECT ${SELECT_COLUMNS} FROM "MediaText"
                  WHERE "mediaId" IN (${mediaIds.map(() => "?").join(", ")})
                    AND ${STATUS_PREDICATE[options.status ?? "all"]}
                    ${textClause}
                  ${ITEM_ORDER}`
            )
            .all(
                ...mediaIds,
                ...(options.textNorm === undefined ? [] : [options.textNorm])
            ) as StoredRow[]
    ).map(toRow);
};

/** Rows by id, for actions that need to know what they are about to change. */
export const findByIds = (ids: string[]): MediaTextRow[] => {
    if (ids.length === 0) {
        return [];
    }

    return (
        db
            .prepare(
                `SELECT ${SELECT_COLUMNS} FROM "MediaText"
                  WHERE "id" IN (${ids.map(() => "?").join(", ")})`
            )
            .all(...ids) as StoredRow[]
    ).map(toRow);
};

const insertStatement = () =>
    db.prepare(
        `INSERT INTO "MediaText" (
             "id", "mediaId", "text", "textNorm", "firstAtMs", "lastAtMs",
             "confidence", "occurrences", "stability", "boxX", "boxY", "boxW", "boxH",
             "reviewState", "originalText", "reviewedByUserId", "reviewedAt", "reader"
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

/**
 * The rows a run for `reader` must leave alone and not repeat: every reviewed row, and the other
 * readers' unreviewed ones (§5d "A second reading on the desktop").
 *
 * A string the other engine already read is not stored twice. Each reader's run replaces only its
 * own rows, so the second to read a watermark drops its copy, and the item shows it once.
 */
const accountedFor = (mediaId: string, reader: OcrReader): MediaTextRow[] =>
    (
        db
            .prepare(
                `SELECT ${SELECT_COLUMNS} FROM "MediaText"
                  WHERE "mediaId" = ? AND ("reviewState" IS NOT NULL OR "reader" <> ?)`
            )
            .all(mediaId, reader) as StoredRow[]
    ).map(toRow);

/**
 * Replace one reader's machine findings on an item with a new run's.
 *
 * Only that reader's unreviewed rows go. Reviewed ones stay, and any new finding a reviewed row
 * already accounts for is dropped (`keepReviewed`), so a dismissed watermark does not come back
 * and a corrected one is not shown twice. So is one the other reader has already stored.
 *
 * `hasTimeline` is false for a still, which has no `atMs` to record — the same rule
 * `Artifact.atMs` follows.
 */
export const replaceMachineFindings = (
    mediaId: string,
    findings: ReconciledText[],
    hasTimeline = true,
    reader: OcrReader = "tesseract"
): void => {
    const remove = db.prepare(
        `DELETE FROM "MediaText" WHERE "mediaId" = ? AND "reader" = ? AND "reviewState" IS NULL`
    );
    const insert = insertStatement();

    db.transaction(() => {
        remove.run(mediaId, reader);

        for (const finding of keepReviewed(findings, accountedFor(mediaId, reader))) {
            insert.run(
                randomUUID(),
                mediaId,
                finding.text,
                finding.textNorm,
                hasTimeline ? finding.firstAtMs : null,
                hasTimeline ? finding.lastAtMs : null,
                finding.confidence,
                finding.occurrences,
                finding.stability,
                finding.box.x,
                finding.box.y,
                finding.box.w,
                finding.box.h,
                null,
                null,
                null,
                null,
                reader
            );
        }
    })();
};

/**
 * Take a byte-identical twin's findings, review decisions included (§10f).
 *
 * The same bytes say the same thing, so a string somebody dismissed or corrected on one copy
 * is dismissed or corrected on the other. This item's own reviewed rows still win: they are
 * kept, and the twin's readings of the same strings are not added beside them.
 *
 * Only Tesseract's: this is the `ocr` job borrowing an answer. The twin's unreviewed desktop
 * readings stay behind; the helper reads this copy for itself.
 */
export const adoptFindings = (
    mediaId: string,
    twinRows: MediaTextRow[],
    hasTimeline = true
): void => {
    const remove = db.prepare(
        `DELETE FROM "MediaText"
          WHERE "mediaId" = ? AND "reader" = 'tesseract' AND "reviewState" IS NULL`
    );
    const insert = insertStatement();
    const adopted = twinRows.filter((row) => row.reader === "tesseract" || row.reviewState);

    db.transaction(() => {
        remove.run(mediaId);

        for (const row of keepReviewed(adopted, accountedFor(mediaId, "tesseract"))) {
            insert.run(
                randomUUID(),
                mediaId,
                row.text,
                row.textNorm,
                hasTimeline ? row.firstAtMs : null,
                hasTimeline ? row.lastAtMs : null,
                row.confidence,
                row.occurrences,
                row.stability,
                row.box?.x ?? null,
                row.box?.y ?? null,
                row.box?.w ?? null,
                row.box?.h ?? null,
                row.reviewState,
                row.originalText,
                row.reviewedByUserId,
                row.reviewedAt,
                row.reader
            );
        }
    })();
};

/** Does this item have any findings? Used to decide whether a stage is `done` or `empty`. */
export const countForMedia = (mediaId: string): number =>
    (
        db.prepare(`SELECT COUNT(*) AS n FROM "MediaText" WHERE "mediaId" = ?`).get(mediaId) as {
            n: number;
        }
    ).n;

// ─────────────────────────────────────────────────────────────────────────────
// Review (§5d "Reviewing what was read")
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Which rows an action reaches.
 *
 * Confirming applies to what nobody has looked at, so it cannot quietly overwrite a correction.
 * Editing and dismissing apply to everything still shown. Restoring applies to what has been
 * reviewed. The client counts the same way from the summary row (`ocrActionCount`), and the
 * two have to agree for the stale-page guard to mean anything.
 */
const ACTION_SCOPE: Record<OcrReviewAction | "edit", string> = {
    confirm: `"reviewState" IS NULL`,
    dismiss: `"reviewState" IS NOT 'dismissed'`,
    edit: `"reviewState" IS NOT 'dismissed'`,
    restore: `"reviewState" IS NOT NULL`,
};

export interface TargetRow {
    id: string;
    mediaId: string;
}

/** The rows an action on these findings would change. */
export const scopeRowIds = (ids: string[], action: OcrReviewAction | "edit"): TargetRow[] => {
    if (ids.length === 0) {
        return [];
    }

    return db
        .prepare(
            `SELECT "id", "mediaId" FROM "MediaText"
              WHERE "id" IN (${ids.map(() => "?").join(", ")}) AND ${ACTION_SCOPE[action]}`
        )
        .all(...ids) as TargetRow[];
};

/** The rows an action on these whole strings would change. */
export const scopeStrings = (
    textNorms: string[],
    action: OcrReviewAction | "edit"
): TargetRow[] => {
    if (textNorms.length === 0) {
        return [];
    }

    return db
        .prepare(
            `SELECT "id", "mediaId" FROM "MediaText"
              WHERE "textNorm" IN (${textNorms.map(() => "?").join(", ")})
                AND ${ACTION_SCOPE[action]}`
        )
        .all(...textNorms) as TargetRow[];
};

/** Many ids per statement, under SQLite's bound-parameter ceiling. */
const CHUNK = 500;

const inChunks = (ids: string[], run: (chunk: string[]) => void): void => {
    for (let at = 0; at < ids.length; at += CHUNK) {
        run(ids.slice(at, at + CHUNK));
    }
};

/**
 * Mark rows confirmed or dismissed.
 *
 * Either way the row is now a person's decision, so an accept that corrected it no longer owns
 * it: undoing that accept leaves it as it is.
 */
export const setReviewState = (
    ids: string[],
    state: "confirmed" | "dismissed",
    userId: string
): void => {
    db.transaction(() =>
        inChunks(ids, (chunk) =>
            db
                .prepare(
                    `UPDATE "MediaText"
                        SET "reviewState" = ?, "reviewedByUserId" = ?,
                            "reviewedAt" = CURRENT_TIMESTAMP, "correctedByBatchId" = NULL
                      WHERE "id" IN (${chunk.map(() => "?").join(", ")})`
                )
                .run(state, userId, ...chunk)
        )
    )();
};

/**
 * Correct the text of these rows.
 *
 * The engine's reading is kept the first time a row is corrected and never overwritten after,
 * so a second correction can still be undone to what was actually read. Correcting a row back
 * to exactly what was read is the same as confirming it, and is recorded that way: an "edit"
 * that changes nothing would show an edited badge over the original text.
 *
 * A correction made here is a person's, so it is no accept's any more (`correctedByBatchId`); an
 * accept marks its own afterwards with `markCorrectedBy`, once its batch exists.
 */
export const editText = (ids: string[], text: string, userId: string): void => {
    const textNorm = normalizeText(text);

    db.transaction(() =>
        inChunks(ids, (chunk) =>
            db
                .prepare(
                    `UPDATE "MediaText"
                        SET "reviewState" = CASE WHEN COALESCE("originalText", "text") = :text
                                                 THEN 'confirmed' ELSE 'edited' END,
                            "originalText" = CASE WHEN COALESCE("originalText", "text") = :text
                                                  THEN NULL
                                                  ELSE COALESCE("originalText", "text") END,
                            "text" = :text,
                            "textNorm" = :textNorm,
                            "reviewedByUserId" = :userId,
                            "reviewedAt" = CURRENT_TIMESTAMP,
                            "correctedByBatchId" = NULL
                      WHERE "id" IN (${chunk.map((_, index) => `:id${index}`).join(", ")})`
                )
                .run({
                    text,
                    textNorm,
                    userId,
                    ...Object.fromEntries(chunk.map((id, index) => [`id${index}`, id])),
                })
        )
    )();
};

/**
 * Undo a review: the row goes back to being an unreviewed machine finding, and a corrected one
 * gets the engine's reading back.
 *
 * One row at a time because the restored reading's normalised form is computed here, where the
 * rule for it lives, rather than approximated in SQL.
 */
export const restore = (ids: string[]): void => {
    const update = db.prepare(
        `UPDATE "MediaText"
            SET "text" = ?, "textNorm" = ?, "originalText" = NULL, "reviewState" = NULL,
                "reviewedByUserId" = NULL, "reviewedAt" = NULL, "correctedByBatchId" = NULL
          WHERE "id" = ?`
    );

    db.transaction(() => {
        for (const row of findByIds(ids)) {
            const text = row.originalText ?? row.text;

            update.run(text, normalizeText(text), row.id);
        }
    })();
};

/**
 * Record that these corrections were an OCR accept's (§5d), so undoing its batch puts them back.
 * Only rows that are still corrections: one the accept found already read right is a confirmation.
 */
export const markCorrectedBy = (ids: string[], batchId: string): void => {
    db.transaction(() =>
        inChunks(ids, (chunk) =>
            db
                .prepare(
                    `UPDATE "MediaText" SET "correctedByBatchId" = ?
                      WHERE "id" IN (${chunk.map(() => "?").join(", ")})
                        AND "reviewState" = 'edited'`
                )
                .run(batchId, ...chunk)
        )
    )();
};

/** What restoring some corrections changed: their items, and the strings before and after. */
export interface Restored {
    mediaIds: string[];
    textNorms: string[];
}

const restoreRows = (rows: Array<{ id: string; mediaId: string; textNorm: string }>): Restored => {
    restore(rows.map((row) => row.id));

    const after = findByIds(rows.map((row) => row.id));

    return {
        mediaIds: [...new Set(rows.map((row) => row.mediaId))],
        textNorms: [...new Set([...rows, ...after].map((row) => row.textNorm))],
    };
};

/**
 * Put back what an undone accept corrected (§5d): every reading it rewrote that nobody has
 * edited, confirmed or dismissed since. Those are a person's now and stay.
 */
export const restoreForBatch = (batchId: string): Restored =>
    db.transaction(() =>
        restoreRows(
            db
                .prepare(
                    `SELECT "id", "mediaId", "textNorm" FROM "MediaText"
                      WHERE "correctedByBatchId" = ? AND "reviewState" = 'edited'`
                )
                .all(batchId) as Array<{ id: string; mediaId: string; textNorm: string }>
        )
    )();

/**
 * Put back the engine's reading on every finding of one string that was corrected from
 * `originalText`: one row of a performer's "Read on screen" (§5d).
 */
export const restoreString = (textNorm: string, originalText: string): Restored =>
    db.transaction(() =>
        restoreRows(
            db
                .prepare(
                    `SELECT "id", "mediaId", "textNorm" FROM "MediaText"
                      WHERE "textNorm" = ? AND "originalText" = ? AND "reviewState" = 'edited'`
                )
                .all(textNorm, originalText) as Array<{
                id: string;
                mediaId: string;
                textNorm: string;
            }>
        )
    )();

/**
 * Keep an accept's correction as a person's own (§5d "Read right after all?"): it stops being
 * the accept's, so undoing the accept leaves it, and nobody is asked about it again.
 */
export const keepCorrection = (textNorm: string, originalText: string, userId: string): string[] =>
    db
        .prepare(
            `UPDATE "MediaText"
                SET "correctedByBatchId" = NULL, "reviewedByUserId" = ?,
                    "reviewedAt" = CURRENT_TIMESTAMP
              WHERE "textNorm" = ? AND "originalText" = ? AND "correctedByBatchId" IS NOT NULL
          RETURNING "mediaId"`
        )
        .pluck()
        .all(userId, textNorm, originalText) as string[];

/** One correction an accept made, grouped by what it read and what it now says. */
export interface AcceptCorrection {
    text: string;
    textNorm: string;
    originalText: string;
    batchId: string;
    batchAt: string;
    batchUndoneAt: string | null;
    itemCount: number;
    sampleMediaId: string;
}

/**
 * Every correction an accept made that still stands, grouped (§5d "Read right after all?"). Few:
 * one group per misreading somebody accepted, from the partial index.
 */
export const acceptCorrections = (): AcceptCorrection[] =>
    db
        .prepare(
            `SELECT t."text", t."textNorm", t."originalText", b."id" AS "batchId",
                    b."createdAt" AS "batchAt", b."undoneAt" AS "batchUndoneAt",
                    COUNT(DISTINCT t."mediaId") AS "itemCount", MIN(t."mediaId") AS "sampleMediaId"
               FROM "MediaText" t
               JOIN "TagBatch" b ON b."id" = t."correctedByBatchId"
              WHERE t."correctedByBatchId" IS NOT NULL AND t."reviewState" = 'edited'
              GROUP BY t."textNorm", t."originalText", b."id"
              ORDER BY b."createdAt" DESC`
        )
        .all() as AcceptCorrection[];

/**
 * Where a page of strings continues from: the last row's sort value and its `textNorm`.
 *
 * The value keeps its type through the cursor (§4 "Keyset cursors must preserve the sort
 * value's type"). The Rules list (`ocrTagMatchRepo.listQueue`) pages with it.
 */
export interface StringCursor {
    value: number | null;
    textNorm: string;
}

/**
 * A page of the items showing one string, by id: what the queue's "all items" list behind an
 * accept loads.
 *
 * Ordered by id rather than by when an item was added: the index on the findings already
 * holds them in that order, so a page is a range read whatever the library's size. Stable is
 * what matters to a cursor.
 *
 * Only items still in the library. A trashed item's findings stay until it is purged, and
 * tagging an item nobody can open again is work for nothing.
 */
export const listItemIds = (query: {
    /** The libraries the caller may see (§6). Every item query is scoped by these. */
    rootIds: string[];
    textNorm: string;
    after: string | null;
    limit: number;
}): { ids: string[]; next: string | null } => {
    if (query.rootIds.length === 0) {
        return { ids: [], next: null };
    }

    const ids = db
        .prepare(
            `SELECT DISTINCT t."mediaId"
               FROM "MediaText" t
               JOIN "Media" m ON m."id" = t."mediaId"
              WHERE t."textNorm" = ? AND m."listable" = 1
                AND m."listRootId" IN (${query.rootIds.map(() => "?").join(", ")})
                AND (? IS NULL OR t."mediaId" > ?)
              ORDER BY t."mediaId"
              LIMIT ?`
        )
        .pluck()
        .all(
            query.textNorm,
            ...query.rootIds,
            query.after,
            query.after,
            query.limit + 1
        ) as string[];

    const page = ids.slice(0, query.limit);

    return {
        ids: page,
        next: ids.length > query.limit ? (page[page.length - 1] ?? null) : null,
    };
};

/** What a review row needs to say which item it is. */
export interface ItemHead {
    id: string;
    kind: "image" | "video";
    title: string | null;
    listRelPath: string | null;
    durationMs: number | null;
    /** The library it is listed from, which says its room (§21); null when it is not listed. */
    listRootId: string | null;
}

export const listItemHeads = (mediaIds: string[]): ItemHead[] => {
    if (mediaIds.length === 0) {
        return [];
    }

    return db
        .prepare(
            `SELECT "id", "kind", "title", "listRelPath", "durationMs", "listRootId" FROM "Media"
              WHERE "id" IN (${mediaIds.map(() => "?").join(", ")})`
        )
        .all(...mediaIds) as ItemHead[];
};

/** Strings standing on at least this many findings, one an item, dismissed ones aside (§5d). */
export const stringsOnItems = (atLeast: number): string[] =>
    db
        .prepare(
            `SELECT "textNorm" FROM "MediaTextString"
              WHERE -"rowCount" <= -:atLeast AND "rowCount" - "dismissedCount" >= :atLeast`
        )
        .pluck()
        .all({ atLeast }) as string[];
