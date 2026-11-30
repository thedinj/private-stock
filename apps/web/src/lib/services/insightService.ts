import {
    type InsightDismissal,
    type InsightTagLists,
    type InsightsResponse,
    NotFoundError,
    insightListKinds,
    insightSnapshotSchema,
} from "@private-stock/core";
import { insightRepo, jobRepo, tagRepo, userTagRepo } from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import { roomOf } from "./room";
import { visibleTo } from "./tagService";

/**
 * Insights (§14i): one person's snapshot of the request's room, as they may see it.
 *
 * The snapshot is the worker's; this only reads it back and narrows it -- one primary-key read,
 * never the aggregates (§20). Each person sees only their own: the figures are their ratings and
 * views, and the room's population as their libraries make it.
 *
 * What is narrowed here rather than in the worker:
 * - entries the person put away;
 * - the cull (rated 1-2, with its size), only for someone who may delete;
 * - the Review queue lines, only for an administrator -- the worker writes them only for one,
 *   and the check is repeated so a scope taken away takes effect before the next pass;
 * - hearts, read again for "rated highly, not a favourite", so a heart pressed on the page shows
 *   at once rather than after the next pass.
 */

/** Requested work's band: ahead of every sweep, as a pressed button is (§7c). */
const REFRESH_PRIORITY = 50;

/** SQLite's UTC `YYYY-MM-DD HH:MM:SS`, as an ISO instant for the client. */
const isoOf = (sqlite: string): string => `${sqlite.replace(" ", "T")}Z`;

const narrowLists = (
    lists: InsightTagLists,
    dismissed: Set<string>,
    userId: string
): InsightTagLists => {
    const narrowed = { ...lists };

    for (const list of insightListKinds) {
        narrowed[list] = lists[list].filter((entry) => !dismissed.has(`${list}:${entry.tagId}`));
    }

    narrowed.ratedNotFavorite = narrowed.ratedNotFavorite.map((entry) => ({
        ...entry,
        favorite: userTagRepo.isFavorite(userId, entry.tagId),
    }));

    return narrowed;
};

export const getInsights = (auth: AuthContext): InsightsResponse => {
    const domain = roomOf(auth);
    const row = insightRepo.findSnapshot(auth.userId, domain);
    const refreshing = jobRepo.isLive("insights");

    if (!row) {
        return { computedAt: null, refreshing, snapshot: null };
    }

    // A snapshot from an older shape reads as none until the next pass replaces it.
    const parsed = insightSnapshotSchema.safeParse(JSON.parse(row.payloadJson));

    if (!parsed.success) {
        return { computedAt: null, refreshing, snapshot: null };
    }

    const snapshot = parsed.data;
    const dismissed = insightRepo.dismissedKeys(auth.userId);

    return {
        computedAt: isoOf(row.computedAt),
        refreshing,
        snapshot: {
            ...snapshot,
            tags: {
                performer: narrowLists(snapshot.tags.performer, dismissed, auth.userId),
                source: narrowLists(snapshot.tags.source, dismissed, auth.userId),
            },
            backlog: {
                ...snapshot.backlog,
                cull: auth.scopes.includes("delete") ? snapshot.backlog.cull : null,
            },
            review: auth.scopes.includes("admin") ? snapshot.review : null,
        },
    };
};

/** Work everybody's snapshots out again now, rather than when the site is next quiet. */
export const refreshInsights = (auth: AuthContext): { refreshing: true } => {
    roomOf(auth);
    jobRepo.requestKind("insights", auth.userId, REFRESH_PRIORITY);

    return { refreshing: true };
};

/** Put an entry away, or bring it back. Only on a tag the person can see in this room. */
export const setDismissed = (
    input: InsightDismissal,
    dismissed: boolean,
    auth: AuthContext
): { dismissed: boolean } => {
    const tag = tagRepo.findById(input.tagId);

    if (!tag || !visibleTo(tag, auth)) {
        throw new NotFoundError("Tag not found");
    }

    if (dismissed) {
        insightRepo.dismiss(auth.userId, input.list, input.tagId);
    } else {
        insightRepo.undismiss(auth.userId, input.list, input.tagId);
    }

    return { dismissed };
};
