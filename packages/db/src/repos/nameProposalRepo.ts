import { randomUUID } from "node:crypto";

import type { DomainKind, HandleFinding, ProposalTag } from "@private-stock/core";

import { db } from "../db.js";

/**
 * New names (§5d "New names"): what proposals are made from, and the decisions about them.
 *
 * Proposals are not stored. They are grouped from the readings each time the list is asked for --
 * a few thousand readings hold a slash, and grouping them is milliseconds -- so a proposal is
 * never stale, and the only rows are decisions (`NameProposal`).
 */

const marks = (items: unknown[]): string => items.map(() => "?").join(", ");

/**
 * Every reading that could hold a handle, on items these libraries show: not dismissed, and not a
 * string somebody has already said who it is -- an accepted pair is a rule, and its string is
 * that tag's whatever its handle says.
 */
export const handleFindings = (rootIds: string[]): HandleFinding[] => {
    if (rootIds.length === 0) {
        return [];
    }

    return db
        .prepare(
            `SELECT t."mediaId", t."text", t."textNorm"
               FROM "MediaText" t
               JOIN "Media" m ON m."id" = t."mediaId"
              WHERE instr(t."textNorm", '/') > 0
                AND t."reviewState" IS NOT 'dismissed'
                AND m."listable" = 1
                AND m."listRootId" IN (${marks(rootIds)})
                AND NOT EXISTS (SELECT 1 FROM "OcrTagMatch" o
                                 WHERE o."textNorm" = t."textNorm" AND o."state" = 'accepted')`
        )
        .all(...rootIds) as HandleFinding[];
};

/**
 * The public performers and sources of the room on every item `handleFindings` reads, by item.
 *
 * One join over the same readings rather than the items' ids in chunks: on the NAS the chunks
 * were a second for five thousand items, warm, and the join is under a tenth of that.
 */
export const tagsOnFindings = (
    rootIds: string[],
    domain: DomainKind
): Map<string, ProposalTag[]> => {
    const byItem = new Map<string, ProposalTag[]>();

    if (rootIds.length === 0) {
        return byItem;
    }

    const rows = db
        .prepare(
            `SELECT DISTINCT t."mediaId", g."id" AS "tagId", g."name", g."kind",
                    g."unnamed" IS NOT NULL AS "unnamed"
               FROM "MediaText" t
               JOIN "Media" m ON m."id" = t."mediaId"
               JOIN "MediaTag" mt ON mt."mediaId" = t."mediaId" AND mt."userId" IS NULL
               JOIN "Tag" g ON g."id" = mt."tagId"
              WHERE instr(t."textNorm", '/') > 0
                AND t."reviewState" IS NOT 'dismissed'
                AND m."listable" = 1
                AND m."listRootId" IN (${marks(rootIds)})
                AND g."ownerId" IS NULL AND g."kind" IN ('performer', 'source')
                AND g."domain" = ?`
        )
        .all(...rootIds, domain) as Array<
        Omit<ProposalTag, "unnamed"> & { mediaId: string; unnamed: 0 | 1 }
    >;

    for (const { mediaId, unnamed, ...tag } of rows) {
        byItem.set(mediaId, [...(byItem.get(mediaId) ?? []), { ...tag, unnamed: unnamed === 1 }]);
    }

    return byItem;
};

/** The room's public performers and sources, by id: what a handle is matched against. */
export const roomTagIds = (domain: DomainKind): Set<string> =>
    new Set(
        db
            .prepare(
                `SELECT "id" FROM "Tag"
                  WHERE "ownerId" IS NULL AND "kind" IN ('performer', 'source') AND "domain" = ?`
            )
            .pluck()
            .all(domain) as string[]
    );

// ─────────────────────────────────────────────────────────────────────────────
// Decisions

export interface DecisionRow {
    id: string;
    nameKey: string;
    state: "later" | "notName" | "added";
    note: string | null;
    itemCount: number;
    tagId: string | null;
    tagName: string | null;
    tagKind: string | null;
    batchId: string | null;
    coinedTag: 1 | null;
    addedAliases: string | null;
    renamedFrom: string | null;
    /** The rename named a mystery performer (§6): its undo makes them one again. */
    namedMystery: 1 | null;
    decidedAt: string;
}

const DECISION_COLUMNS = `p."id", p."nameKey", p."state", p."note", p."itemCount", p."tagId",
    g."name" AS "tagName", g."kind" AS "tagKind", p."batchId", p."coinedTag", p."addedAliases",
    p."renamedFrom", p."namedMystery", p."decidedAt"`;

/** Every decision in the room, newest first. Tens to hundreds: a person made each one. */
export const listDecisions = (domain: DomainKind): DecisionRow[] =>
    db
        .prepare(
            `SELECT ${DECISION_COLUMNS}
               FROM "NameProposal" p LEFT JOIN "Tag" g ON g."id" = p."tagId"
              WHERE p."domain" = ?
              ORDER BY p."decidedAt" DESC, p."id"`
        )
        .all(domain) as DecisionRow[];

export const findDecision = (domain: DomainKind, nameKey: string): DecisionRow | undefined =>
    db
        .prepare(
            `SELECT ${DECISION_COLUMNS}
               FROM "NameProposal" p LEFT JOIN "Tag" g ON g."id" = p."tagId"
              WHERE p."domain" = ? AND p."nameKey" = ?`
        )
        .get(domain, nameKey) as DecisionRow | undefined;

export interface DecisionInput {
    domain: DomainKind;
    nameKey: string;
    state: DecisionRow["state"];
    note?: string | null;
    itemCount: number;
    userId: string;
    tagId?: string | null;
    batchId?: string | null;
    coinedTag?: boolean;
    addedAliases?: string[];
    renamedFrom?: string | null;
    namedMystery?: boolean;
}

/** Records a decision, replacing whatever was decided about the name before. */
export const record = (input: DecisionInput): void => {
    db.prepare(
        `INSERT INTO "NameProposal"
             ("id", "domain", "nameKey", "state", "note", "itemCount", "tagId", "batchId",
              "coinedTag", "addedAliases", "renamedFrom", "namedMystery",
              "decidedByUserId", "decidedAt")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT ("domain", "nameKey") DO UPDATE SET
             "state" = excluded."state", "note" = excluded."note",
             "itemCount" = excluded."itemCount", "tagId" = excluded."tagId",
             "batchId" = excluded."batchId", "coinedTag" = excluded."coinedTag",
             "addedAliases" = excluded."addedAliases", "renamedFrom" = excluded."renamedFrom",
             "namedMystery" = excluded."namedMystery",
             "decidedByUserId" = excluded."decidedByUserId", "decidedAt" = CURRENT_TIMESTAMP`
    ).run(
        randomUUID(),
        input.domain,
        input.nameKey,
        input.state,
        input.note ?? null,
        input.itemCount,
        input.tagId ?? null,
        input.batchId ?? null,
        input.coinedTag ? 1 : null,
        input.addedAliases && input.addedAliases.length > 0
            ? JSON.stringify(input.addedAliases)
            : null,
        input.renamedFrom ?? null,
        input.namedMystery ? 1 : null,
        input.userId
    );
};

/** Brings a name back to Waiting. */
export const remove = (domain: DomainKind, nameKey: string): void => {
    db.prepare(`DELETE FROM "NameProposal" WHERE "domain" = ? AND "nameKey" = ?`).run(
        domain,
        nameKey
    );
};
