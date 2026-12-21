import {
    DEFAULT_CLEAR_OUT_SWITCHES,
    type DomainKind,
    INSIGHT_COLD_DAYS,
    INSIGHT_NEVER_OPENED_DAYS,
    INSIGHT_SNAPSHOT_VERSION,
    INSIGHT_STRIP_KEEP,
    INSIGHT_WATCHED_OFTEN,
    type InsightInventory,
    type InsightItemList,
    type InsightItemListKind,
    type InsightKeywordStat,
    type InsightPairStat,
    type InsightSnapshot,
    type InsightTagStat,
    coStarNetwork,
    hasScope,
    frequentPairs,
    insightItemListKinds,
    keywordInsightLists,
    pairInsights,
    performerFigures,
    starPerformers,
    parseDomain,
    tagInsightLists,
} from "@private-stock/core";
import {
    type InventoryGroupRow,
    clearOutRepo,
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
 * Every aggregate is read one library at a time and combined here, with a breath between: an
 * item is in exactly one library, so the sums are exact and the top few of the whole room are
 * among the top few of its libraries, and no single statement holds the loop for a whole room
 * on a cold disk (§7e).
 */

type Viewer = { userId: string; rootIds: string[] };

const THRESHOLDS = {
    watchedOften: INSIGHT_WATCHED_OFTEN,
    neverOpenedDays: INSIGHT_NEVER_OPENED_DAYS,
    lovedUnseenDays: INSIGHT_COLD_DAYS,
};

/** The tag figures that add across libraries; `lastViewedAt` is the latest instead. */
const SUMMED = [
    "videos",
    "rated",
    "ratingSum",
    "ratedLow",
    "rated1",
    "rated2",
    "rated3",
    "unwatched",
    "rated5",
    "rated4",
    "hearted",
    "clips",
    "captures",
    "listed",
    "recentWatched",
    "recentClips",
    "recentCaptures",
    "recentListed",
    "recentRatedHigh",
    "recentHearted",
] as const satisfies readonly (keyof insightRepo.TagStatRow)[];

/** Per-library tag figures summed into the room's, with the mention counts joined on. */
export const sumTagStats = (
    parts: insightRepo.TagStatRow[][],
    mentions: Map<string, insightRepo.MentionRow>
): InsightTagStat[] => {
    const byTag = new Map<string, InsightTagStat>();

    for (const part of parts) {
        for (const stat of part) {
            const seen = byTag.get(stat.tagId);

            if (!seen) {
                byTag.set(stat.tagId, { ...stat, mentions: 0 });
                continue;
            }

            for (const field of SUMMED) seen[field] += stat[field];

            if (stat.lastViewedAt !== null && (seen.lastViewedAt ?? "") < stat.lastViewedAt) {
                seen.lastViewedAt = stat.lastViewedAt;
            }
        }
    }

    // A tag named by files but carried by none the person can see still belongs on "most named,
    // least tagged" -- that is the case the list is for -- and a favourite like that is the
    // shortest supply of all.
    for (const [tagId, mention] of mentions) {
        if (!byTag.has(tagId)) {
            byTag.set(tagId, {
                tagId,
                name: mention.name,
                favorite: mention.favorite,
                ...(Object.fromEntries(SUMMED.map((field) => [field, 0])) as Record<
                    (typeof SUMMED)[number],
                    number
                >),
                lastViewedAt: null,
                mentions: 0,
            });
        }
    }

    return [...byTag.values()].map((stat) => ({
        ...stat,
        mentions: mentions.get(stat.tagId)?.n ?? 0,
    }));
};

const sumPairs = (parts: InsightPairStat[][]): InsightPairStat[] => {
    const byPair = new Map<string, InsightPairStat>();

    for (const pair of parts.flat()) {
        const key = `${pair.a}:${pair.b}`;
        const seen = byPair.get(key);

        if (seen) {
            seen.videos += pair.videos;
            seen.rated += pair.rated;
            seen.ratingSum += pair.ratingSum;
            seen.kept += pair.kept;
            seen.high += pair.high;
        } else {
            byPair.set(key, { ...pair });
        }
    }

    return [...byPair.values()];
};

/** Per-library keyword figures summed into the room's. Exported for its test. */
export const sumKeywords = (parts: InsightKeywordStat[][]): InsightKeywordStat[] => {
    const byTag = new Map<string, InsightKeywordStat>();

    for (const stat of parts.flat()) {
        const seen = byTag.get(stat.tagId);

        if (seen) {
            seen.videos += stat.videos;
            seen.rated += stat.rated;
            seen.ratingSum += stat.ratingSum;
        } else {
            byTag.set(stat.tagId, { ...stat });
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

/** Each library's counts per month or year added together, oldest first. */
const sumByKey = (rows: { key: string; count: number }[]): { key: string; count: number }[] => {
    const counts = new Map<string, number>();

    for (const row of rows) counts.set(row.key, (counts.get(row.key) ?? 0) + row.count);

    return [...counts.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, count]) => ({ key, count }));
};

/** What the inventory reads besides the grouped pass, each a count per key. */
export interface InventoryCounts {
    savedByMonth: { key: string; count: number }[];
    savedByDay: { key: string; count: number }[];
    recordedByYear: { key: string; count: number }[];
    /** Videos by `NameOrigin`, `namedOnly` aside (that one is in the groups). */
    nameOrigins: { key: string; count: number }[];
}

/** The inventory from the grouped pass. Exported for its test. */
export const inventoryOf = (
    groups: InventoryGroupRow[],
    labels: Map<string, string>,
    counts: InventoryCounts,
    own: { clips: number; captures: number },
    /** The videos a send of Thin or worse would take now (`clearOutRepo.pileVideoBytes`). */
    pileBytes = 0
): InsightInventory => {
    const videos = groups.filter((group) => group.kind === "video");
    const libraries = new Map<
        string,
        { items: number; bytes: number; videos: number; withPerformer: number; namedOnly: number }
    >();

    for (const group of groups) {
        const library = libraries.get(group.rootId) ?? {
            items: 0,
            bytes: 0,
            videos: 0,
            withPerformer: 0,
            namedOnly: 0,
        };

        library.items += group.items;
        library.bytes += group.bytes;

        // Organising, like every set Insights opens, is counted over videos (§14i).
        if (group.kind === "video") {
            library.videos += group.items;
            library.withPerformer += group.withPerformer;
            library.namedOnly += group.namedOnly;
        }

        libraries.set(group.rootId, library);
    }

    const origins = new Map(sumByKey(counts.nameOrigins).map((row) => [row.key, row.count]));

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
        // Taste and viewing are the videos' (§14i): a photo is never "watched".
        ratings: [
            sum(videos, "rating1"),
            sum(videos, "rating2"),
            sum(videos, "rating3"),
            sum(videos, "rating4"),
            sum(videos, "rating5"),
        ],
        keywordRatings: [
            sum(videos, "keywordRating1"),
            sum(videos, "keywordRating2"),
            sum(videos, "keywordRating3"),
            sum(videos, "keywordRating4"),
            sum(videos, "keywordRating5"),
        ],
        coverage: {
            rated: ["rating1", "rating2", "rating3", "rating4", "rating5"].reduce(
                (total, field) => total + sum(videos, field as keyof InventoryGroupRow),
                0
            ),
            watched: sum(videos, "watched"),
            withPerformer: sum(videos, "withPerformer"),
            withKeyword: sum(videos, "withKeyword"),
            hearted: sum(videos, "hearted"),
            clipped: sum(videos, "clipped"),
        },
        nameOrigins: {
            hand: origins.get("hand") ?? 0,
            face: (origins.get("face") ?? 0) + (origins.get("faceConfirmed") ?? 0),
            onScreen: (origins.get("onScreen") ?? 0) + (origins.get("onScreenConfirmed") ?? 0),
            filename: (origins.get("filename") ?? 0) + (origins.get("filenameConfirmed") ?? 0),
            namedOnly: sum(videos, "namedOnly"),
            faceConfirmed: origins.get("faceConfirmed") ?? 0,
            onScreenConfirmed: origins.get("onScreenConfirmed") ?? 0,
            filenameConfirmed: origins.get("filenameConfirmed") ?? 0,
        },
        diskByRating: {
            low: sum(videos, "cullBytes"),
            lowInPile: pileBytes,
            mid: sum(videos, "midBytes"),
            high: sum(videos, "highBytes"),
            unrated: sum(videos, "unratedBytes"),
            photos: sum(
                groups.filter((group) => group.kind !== "video"),
                "bytes"
            ),
        },
        savedByMonth: sumByKey(counts.savedByMonth),
        savedByDay: sumByKey(counts.savedByDay),
        recordedByYear: sumByKey(counts.recordedByYear),
    };
};

/** Which grouped figure counts each item list, and which its bytes. */
const ITEM_COUNTS: Record<
    InsightItemListKind,
    { count: keyof InventoryGroupRow; bytes?: keyof InventoryGroupRow; descending: boolean }
> = {
    watchedOftenUnrated: { count: "watchedOftenUnrated", descending: true },
    neverOpened: { count: "neverOpened", descending: false },
    largestUnwatched: { count: "unwatched", bytes: "unwatchedBytes", descending: true },
    lovedUnseen: { count: "lovedUnseen", descending: false },
};

/** The room's first few of one list, from each library's first few. Exported for its test. */
export const mergeTop = (
    parts: { mediaId: string; key: number | string }[][],
    descending: boolean
): string[] =>
    parts
        .flat()
        .sort((a, b) => {
            const order = a.key < b.key ? -1 : a.key > b.key ? 1 : 0;

            return (descending ? -order : order) || a.mediaId.localeCompare(b.mediaId);
        })
        .slice(0, INSIGHT_STRIP_KEEP)
        .map((row) => row.mediaId);

/** The person's average of `ratings` (1★ to 5★ counts), or null when there are none. */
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
    const counts: InventoryCounts = {
        savedByMonth: [],
        savedByDay: [],
        recordedByYear: [],
        nameOrigins: [],
    };
    const tagParts: insightRepo.TagStatRow[][] = [];
    const pairParts: InsightPairStat[][] = [];
    const keywordParts: InsightKeywordStat[][] = [];
    const itemParts = new Map<InsightItemListKind, { mediaId: string; key: number | string }[][]>(
        insightItemListKinds.map((list) => [list, []])
    );
    let clips = 0;
    let captures = 0;

    for (const rootId of viewer.rootIds) {
        const one = { userId: viewer.userId, rootIds: [rootId] };

        groups.push(...insightRepo.inventoryGroups(one, THRESHOLDS));
        since = await breathe(since);
        counts.savedByMonth.push(...insightRepo.savedByMonth(one));
        since = await breathe(since);
        counts.savedByDay.push(...insightRepo.savedByDay(one));
        since = await breathe(since);
        counts.recordedByYear.push(...insightRepo.recordedByYear(one));
        since = await breathe(since);
        counts.nameOrigins.push(...insightRepo.nameOrigins(one));

        const own = insightRepo.ownWork(one);

        clips += own.clips;
        captures += own.captures;
        since = await breathe(since);

        tagParts.push(insightRepo.tagStats(one, domain));
        since = await breathe(since);

        pairParts.push(insightRepo.pairStats(one, domain));
        since = await breathe(since);

        keywordParts.push(insightRepo.keywordStats(one, domain));
        since = await breathe(since);

        for (const list of insightItemListKinds) {
            itemParts
                .get(list)
                ?.push(insightRepo.topItems(one, list, THRESHOLDS, INSIGHT_STRIP_KEEP));
            since = await breathe(since);
        }
    }

    // With every keep on, as the Clearing out page opens (§10j). Writable libraries only, as a
    // send's are; a read of the room's own ratings, so its cost is the pile's size.
    const pileBytes = clearOutRepo.pileVideoBytes(
        viewer.userId,
        viewer.rootIds,
        DEFAULT_CLEAR_OUT_SWITCHES
    );
    const inventory = inventoryOf(groups, labels, counts, { clips, captures }, pileBytes);
    const now = new Date();
    const performers = sumTagStats(tagParts, insightRepo.untaggedMentions(viewer, domain));

    since = await breathe(since);
    const videoGroups = groups.filter((group) => group.kind === "video");
    const names = new Map(performers.map((stat) => [stat.tagId, stat.name]));
    const pairs = sumPairs(pairParts);
    const stars = starPerformers(performers);
    const items = Object.fromEntries(
        insightItemListKinds.map((list): [InsightItemListKind, InsightItemList] => {
            const { count, bytes, descending } = ITEM_COUNTS[list];

            return [
                list,
                {
                    count: sum(videoGroups, count),
                    bytes: bytes ? sum(videoGroups, bytes) : 0,
                    mediaIds: mergeTop(itemParts.get(list) ?? [], descending),
                },
            ];
        })
    ) as Record<InsightItemListKind, InsightItemList>;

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
            tags: {
                performer: tagInsightLists(performers, now),
            },
            keywords: keywordInsightLists(
                sumKeywords(keywordParts),
                meanRating(inventory.keywordRatings)
            ),
            pairs: pairInsights(pairs, names, stars),
            frequentPairs: frequentPairs(pairs, names),
            performerFigures: performerFigures(performers),
            network: coStarNetwork(pairs, performers, stars),
            items,
            // Videos, like the Library's Videos tab each line opens -- where the tagging and
            // deleting tools are; the All tab is the mixed wall without them (§14i).
            backlog: {
                noPerformer: sum(videoGroups, "items") - sum(videoGroups, "withPerformer"),
                cull: {
                    items: sum(videoGroups, "cullItems"),
                    bytes: sum(videoGroups, "cullBytes"),
                },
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
    const started = Date.now();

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

    // The time is what to watch on the NAS (§14i): every figure here is a read of the room.
    console.log(`Insights: ${written} snapshot(s) written in ${Date.now() - started} ms`);
};
