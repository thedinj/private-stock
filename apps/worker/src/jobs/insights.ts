import {
    type DomainKind,
    INSIGHT_NEVER_OPENED_DAYS,
    INSIGHT_SNAPSHOT_VERSION,
    INSIGHT_WATCHED_OFTEN,
    type InsightInventory,
    type InsightSnapshot,
    type InsightTagKind,
    type InsightTagStat,
    hasScope,
    insightTagKinds,
    parseDomain,
    tagInsightLists,
} from "@private-stock/core";
import {
    type InventoryGroupRow,
    dupeRepo,
    insightRepo,
    mediaRootRepo,
    trashRepo,
    userRepo,
} from "@private-stock/db";

import { breathe } from "../eventLoop.js";

/**
 * The `insights` job (§14i): every person's snapshot of every room they can reach.
 *
 * One job for the household, coalescing. Queued every few hours as background work, so the claim
 * loop holds it while anybody is using the site (§7c); the page's Refresh asks for it, which runs
 * it then. A household is a handful of people, so redoing everyone on a Refresh costs little more
 * than redoing one, and keeps the job to one kind of row in the queue.
 *
 * Every aggregate is read one library at a time and summed here, with a breath between: an
 * item is in exactly one library, so the sums are exact, and no single statement holds the loop
 * for a whole room on a cold disk (§7e).
 */

type Viewer = { userId: string; rootIds: string[] };

const sumTagStats = (parts: InsightTagStat[][]): InsightTagStat[] => {
    const byTag = new Map<string, InsightTagStat>();

    for (const part of parts) {
        for (const stat of part) {
            const seen = byTag.get(stat.tagId);

            if (!seen) {
                byTag.set(stat.tagId, { ...stat });
                continue;
            }

            seen.items += stat.items;
            seen.rated += stat.rated;
            seen.ratingSum += stat.ratingSum;
            seen.unwatched += stat.unwatched;

            if (stat.lastViewedAt !== null && (seen.lastViewedAt ?? "") < stat.lastViewedAt) {
                seen.lastViewedAt = stat.lastViewedAt;
            }
        }
    }

    return [...byTag.values()];
};

const countsBy = (
    groups: InventoryGroupRow[],
    key: (group: InventoryGroupRow) => string | null
): { key: string; count: number }[] => {
    const counts = new Map<string, number>();

    for (const group of groups) {
        const value = key(group);

        if (value !== null) counts.set(value, (counts.get(value) ?? 0) + group.items);
    }

    return [...counts.entries()]
        .map(([value, count]) => ({ key: value, count }))
        .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
};

const sum = (groups: InventoryGroupRow[], field: keyof InventoryGroupRow): number =>
    groups.reduce((total, group) => total + Number(group[field] ?? 0), 0);

/** The inventory from the grouped pass. Exported for its test. */
export const inventoryOf = (
    groups: InventoryGroupRow[],
    labels: Map<string, string>,
    added: { key: string; count: number }[],
    own: { clips: number; captures: number }
): InsightInventory => {
    const videos = groups.filter((group) => group.kind === "video");
    const libraries = new Map<string, { items: number; bytes: number }>();

    for (const group of groups) {
        const library = libraries.get(group.rootId) ?? { items: 0, bytes: 0 };

        library.items += group.items;
        library.bytes += group.bytes;
        libraries.set(group.rootId, library);
    }

    const months = new Map<string, number>();

    for (const month of added) months.set(month.key, (months.get(month.key) ?? 0) + month.count);

    return {
        videos: sum(videos, "items"),
        images: sum(
            groups.filter((group) => group.kind === "image"),
            "items"
        ),
        clips: own.clips,
        captures: own.captures,
        videoDurationMs: sum(videos, "durationMs"),
        bytes: sum(groups, "bytes"),
        libraries: [...libraries.entries()]
            .map(([rootId, library]) => ({
                rootId,
                label: labels.get(rootId) ?? "",
                ...library,
            }))
            .sort((a, b) => b.items - a.items),
        resolutions: countsBy(videos, (group) => group.resolution),
        orientations: countsBy(groups, (group) => group.orientation),
        codecs: countsBy(videos, (group) => group.codec),
        ratings: [
            sum(groups, "rating1"),
            sum(groups, "rating2"),
            sum(groups, "rating3"),
            sum(groups, "rating4"),
            sum(groups, "rating5"),
        ],
        coverage: {
            rated: ["rating1", "rating2", "rating3", "rating4", "rating5"].reduce(
                (total, field) => total + sum(groups, field as keyof InventoryGroupRow),
                0
            ),
            watched: sum(groups, "watched"),
            withPerformer: sum(groups, "withPerformer"),
        },
        addedByMonth: [...months.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, count]) => ({ key, count })),
    };
};

/** The person's average rating in the room, or null when they have rated nothing there. */
const meanRating = (ratings: number[]): number | null => {
    const count = ratings.reduce((total, n) => total + n, 0);

    return count === 0
        ? null
        : ratings.reduce((total, n, index) => total + n * (index + 1), 0) / count;
};

const snapshotFor = async (
    viewer: Viewer,
    domain: DomainKind,
    isAdmin: boolean,
    labels: Map<string, string>,
    since: number
): Promise<{ snapshot: InsightSnapshot; since: number }> => {
    const groups: InventoryGroupRow[] = [];
    const added: { key: string; count: number }[] = [];
    const tagParts = new Map<InsightTagKind, InsightTagStat[][]>(
        insightTagKinds.map((kind) => [kind, []])
    );
    let clips = 0;
    let captures = 0;

    for (const rootId of viewer.rootIds) {
        const one = { userId: viewer.userId, rootIds: [rootId] };

        groups.push(
            ...insightRepo.inventoryGroups(one, {
                watchedOften: INSIGHT_WATCHED_OFTEN,
                neverOpenedDays: INSIGHT_NEVER_OPENED_DAYS,
            })
        );
        since = await breathe(since);
        added.push(...insightRepo.addedByMonth(one));
        since = await breathe(since);

        const own = insightRepo.ownWork(one);

        clips += own.clips;
        captures += own.captures;

        for (const kind of insightTagKinds) {
            tagParts.get(kind)?.push(insightRepo.tagStats(one, domain, kind));
            since = await breathe(since);
        }
    }

    const inventory = inventoryOf(groups, labels, added, { clips, captures });
    const mean = meanRating(inventory.ratings);
    const now = new Date();
    const performer = tagInsightLists(sumTagStats(tagParts.get("performer") ?? []), mean, now);
    const source = tagInsightLists(sumTagStats(tagParts.get("source") ?? []), mean, now);

    // What a favourite in short supply is probably missing: items that name them (§5b).
    const mentions = insightRepo.untaggedMentions(
        viewer,
        [...performer.favoritesFew, ...source.favoritesFew].map((entry) => entry.tagId)
    );

    for (const entry of [...performer.favoritesFew, ...source.favoritesFew]) {
        entry.mentions = mentions.get(entry.tagId) ?? 0;
    }

    since = await breathe(since);

    const review = isAdmin
        ? {
              dupeGroups: dupeRepo.countGroups({ rootIds: viewer.rootIds }),
              trashItems: trashRepo.countPending(viewer.rootIds),
              trashBytes: trashRepo.heldBytes(viewer.rootIds),
          }
        : null;

    return {
        snapshot: {
            version: INSIGHT_SNAPSHOT_VERSION,
            inventory,
            tags: { performer, source },
            backlog: {
                watchedOftenUnrated: sum(groups, "watchedOftenUnrated"),
                neverOpened: sum(groups, "neverOpened"),
                noPerformer: sum(groups, "items") - sum(groups, "withPerformer"),
                cull: { items: sum(groups, "cullItems"), bytes: sum(groups, "cullBytes") },
            },
            review,
        },
        since: await breathe(since),
    };
};

export const runInsights = async (): Promise<void> => {
    const labels = new Map(mediaRootRepo.listEnabledRoots().map((root) => [root.id, root.label]));
    let since = Date.now();
    let written = 0;

    for (const user of userRepo.listUsers()) {
        if (user.disabled) continue;

        const byDomain = new Map<DomainKind, string[]>();

        for (const root of mediaRootRepo.accessibleRoots(user.id)) {
            const domain = parseDomain(root.domain);

            if (domain) byDomain.set(domain, [...(byDomain.get(domain) ?? []), root.id]);
        }

        for (const [domain, rootIds] of byDomain) {
            const result = await snapshotFor(
                { userId: user.id, rootIds },
                domain,
                hasScope(user.scopes, "admin"),
                labels,
                since
            );

            since = result.since;
            insightRepo.saveSnapshot(user.id, domain, JSON.stringify(result.snapshot));
            written += 1;
        }

        insightRepo.dropSnapshotsExcept(user.id, [...byDomain.keys()]);
    }

    console.log(`Insights: ${written} snapshot(s) written`);
};
