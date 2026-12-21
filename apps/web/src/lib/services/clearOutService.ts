import {
    AuthorizationError,
    NotFoundError,
    nukeVerdict,
    type BulkActionFailure,
    type ClearOutBatchResponse,
    type ClearOutPileQuery,
    type ClearOutPileResponse,
    type ClearOutRestoreResponse,
    type ClearOutSpareInput,
    type ClearOutStartInput,
    type ClearOutStartResponse,
    type ClearOutSwitches,
    type NukeItem,
    type NukePreviewResponse,
    type NukeReach,
} from "@private-stock/core";
import { clearOutRepo, mediaRepo, tagRepo, trashRepo } from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import { coverUrl } from "./artService";
import { inRoom, roomOf } from "./room";
import { loadTrashSettings, trashMedia } from "./trashService";

/**
 * Clearing out (§10j): the piles your verdicts make and a performer's nuke, sent to the bin in
 * batches the page asks for one after another.
 *
 * Batches, as "Delete every identical copy" does (§10e): a pile runs to hundreds of items, each
 * going through `trashMedia` with its merge and its own entry, which is far more than one
 * request should hold open on the NAS. Every batch plans its items afresh from what the send was
 * asked to do, so an item rated up, spared or favourited since the page loaded is judged as it
 * is when its turn comes.
 */

const BATCH = 50;

const requireAdmin = (auth: AuthContext): void => {
    if (!auth.scopes.includes("admin")) {
        throw new AuthorizationError("Only an administrator can clear out the library");
    }
};

/** Sending needs deletion too, as every deletion does (§10). */
const requireClearer = (auth: AuthContext): void => {
    requireAdmin(auth);

    if (!auth.scopes.includes("delete")) {
        throw new AuthorizationError("You do not have permission to delete files");
    }
};

export const getPile = (query: ClearOutPileQuery, auth: AuthContext): ClearOutPileResponse => {
    requireAdmin(auth);

    const switches = { favPerformer: query.favPerformer, clips: query.clips };
    const rows = clearOutRepo.pilePage(auth.userId, auth.accessibleRootIds, switches, {
        sort: query.sort,
        sparedOnly: query.spared,
        // One more than the page, to say whether there is another.
        limit: query.limit + 1,
        offset: query.offset,
    });

    return {
        items: rows.slice(0, query.limit).map((row) => ({
            id: row.id,
            title: row.title,
            relPath: row.relPath,
            kind: row.kind,
            bytes: row.bytes,
            rating: row.rating,
            shortSide: row.shortSide,
            durationMs: row.durationMs,
            performer: row.performer,
            coverUrl: coverUrl(row.id, row.coverPath, row.coverGeneratedAt),
            spared: row.spared === 1,
        })),
        hasMore: rows.length > query.limit,
        summary: clearOutRepo.pileSummary(auth.userId, auth.accessibleRootIds, switches),
        lowRes: clearOutRepo.lowResUnrated(auth.userId, auth.accessibleRootIds),
        retentionDays: loadTrashSettings().retentionDays,
    };
};

export const setSpare = (input: ClearOutSpareInput, auth: AuthContext): void => {
    requireAdmin(auth);

    // What you cannot see, you cannot spare: the same answer as for a missing item.
    if (!mediaRepo.findDetail(input.mediaId, auth.userId, auth.accessibleRootIds)) {
        throw new NotFoundError("Media not found");
    }

    clearOutRepo.setSpared(auth.userId, input.mediaId, input.spared);
};

/** A public performer of this room, or not found: a nuke is about the shared vocabulary. */
const performerOf = (tagId: string, auth: AuthContext) => {
    const tag = tagRepo.findById(tagId);

    if (!tag || tag.kind !== "performer" || tag.ownerId !== null || !inRoom(tag, auth)) {
        throw new NotFoundError("Performer not found");
    }

    return tag;
};

const performerItems = (tagId: string, auth: AuthContext): NukeItem[] =>
    clearOutRepo.performerItems(tagId, auth.userId, auth.accessibleRootIds).map((row) => ({
        id: row.id,
        title: row.title,
        relPath: row.relPath,
        kind: row.kind,
        bytes: row.bytes,
        coverUrl: coverUrl(row.id, row.coverPath, row.coverGeneratedAt),
        rating: row.rating,
        favorite: row.favorite === 1,
        seen: row.seen === 1,
        shared: row.shared === 1,
        othersKeep: row.othersKeep === 1,
        hasClip: row.hasClip === 1,
        spared: row.spared === 1,
    }));

export const getNukePreview = (tagId: string, auth: AuthContext): NukePreviewResponse => {
    requireAdmin(auth);

    const tag = performerOf(tagId, auth);

    return {
        tag: { id: tag.id, name: tag.name },
        items: performerItems(tag.id, auth),
        retentionDays: loadTrashSettings().retentionDays,
    };
};

/** What a performer send was asked to do, as stored and read back by every batch. */
interface NukeParams {
    reach: NukeReach;
    moveToGoes: string[];
    moveToStays: string[];
}

const nukeGoes = (tagId: string, params: NukeParams, auth: AuthContext): NukeItem[] => {
    const moves = { toGoes: new Set(params.moveToGoes), toStays: new Set(params.moveToStays) };

    return performerItems(tagId, auth).filter(
        (item) => nukeVerdict(item, params.reach, moves) === "goes"
    );
};

const plural = (count: number): string =>
    `${count.toLocaleString("en-GB")} ${count === 1 ? "item" : "items"}`;

export const startClearOut = (
    input: ClearOutStartInput,
    auth: AuthContext
): ClearOutStartResponse => {
    requireClearer(auth);

    if (input.kind === "pile") {
        const summary = clearOutRepo.pileSummary(
            auth.userId,
            auth.accessibleRootIds,
            input.switches
        );
        const id = clearOutRepo.create({
            userId: auth.userId,
            domain: roomOf(auth),
            kind: "pile",
            tagId: null,
            summary: `Thin or worse · ${plural(summary.goes)}`,
            paramsJson: JSON.stringify(input.switches),
        });

        return { id, planned: summary.goes, plannedBytes: summary.goesBytes };
    }

    const tag = performerOf(input.tagId, auth);
    const params: NukeParams = {
        reach: input.reach,
        moveToGoes: input.moveToGoes,
        moveToStays: input.moveToStays,
    };
    const goes = nukeGoes(tag.id, params, auth);
    const id = clearOutRepo.create({
        userId: auth.userId,
        domain: roomOf(auth),
        kind: "performer",
        tagId: tag.id,
        summary: `Nuke · ${tag.name} · ${plural(goes.length)}`,
        paramsJson: JSON.stringify(params),
    });

    return {
        id,
        planned: goes.length,
        plannedBytes: goes.reduce((sum, item) => sum + item.bytes, 0),
    };
};

/** A send of this room, started by this person: nobody continues someone else's. */
const ownSend = (id: string, auth: AuthContext): clearOutRepo.ClearOutRow => {
    const send = clearOutRepo.findById(id);

    if (!send || send.userId !== auth.userId || send.domain !== roomOf(auth)) {
        throw new NotFoundError("Clear-out not found");
    }

    return send;
};

/**
 * The next batch of a send: up to fifty items after the cursor, planned now, each through
 * `trashMedia` as any deletion is. A failure is reported and the item stays where it is; the
 * cursor moves past it, so it is tried once per send rather than by every batch after it.
 */
export const runBatch = async (
    id: string,
    cursor: string | null,
    auth: AuthContext
): Promise<ClearOutBatchResponse> => {
    requireClearer(auth);

    const send = ownSend(id, auth);
    let planned: { id: string; bytes: number }[];

    if (send.kind === "pile") {
        const switches = JSON.parse(send.paramsJson) as ClearOutSwitches;

        planned = clearOutRepo.pileGoesAfter(
            auth.userId,
            auth.accessibleRootIds,
            switches,
            cursor,
            BATCH
        );
    } else {
        if (!send.tagId) {
            // The performer was deleted or merged away since the send began.
            throw new NotFoundError("Performer not found");
        }

        planned = nukeGoes(send.tagId, JSON.parse(send.paramsJson) as NukeParams, auth)
            .filter((item) => cursor === null || item.id > cursor)
            .sort((a, b) => (a.id < b.id ? -1 : 1))
            .slice(0, BATCH);
    }

    const failed: BulkActionFailure[] = [];
    let trashed = 0;
    let bytes = 0;

    // One at a time and on purpose, as every bulk deletion is: each merge has to see the ones
    // before it (§10c).
    for (const item of planned) {
        try {
            await trashMedia(item.id, auth, { clearOutId: send.id });
            trashed += 1;
            bytes += item.bytes;
        } catch (error) {
            failed.push({
                mediaId: item.id,
                reason:
                    error instanceof Error && error.message ? error.message : "Could not be done",
            });
        }
    }

    clearOutRepo.addProgress(send.id, trashed, bytes);

    const done = planned.length < BATCH;

    if (done) {
        clearOutRepo.finish(send.id);
    }

    const after = clearOutRepo.findById(send.id)!;

    return {
        trashed,
        failed,
        cursor: planned.at(-1)?.id ?? cursor,
        done,
        totalTrashed: after.itemCount,
        totalBytes: after.bytes,
    };
};

/**
 * Puts a whole clear-out back: every one of its entries still in the bin, through the same
 * restore job as the bin's own button (§10). Admin only, as restoring is.
 */
export const restoreClearOut = (id: string, auth: AuthContext): ClearOutRestoreResponse => {
    requireAdmin(auth);

    const send = clearOutRepo.findById(id);

    if (!send || send.domain !== roomOf(auth)) {
        throw new NotFoundError("Clear-out not found");
    }

    const entries = clearOutRepo.openEntries(send.id, auth.accessibleRootIds);

    for (const entry of entries) {
        trashRepo.enqueueMove("restore", entry.id, entry.mediaId, entry.fileId);
    }

    return { queued: entries.length };
};
