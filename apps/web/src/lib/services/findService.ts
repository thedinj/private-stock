import {
    NotFoundError,
    mediaQuerySchema,
    personFilter,
    type FindMatch,
    type FindMatches,
    type FindQuery,
    type MediaListItem,
    type MediaQuery,
    type TileCrop,
} from "@private-stock/core";
import { read, runOffThread, type ReadPlan } from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import {
    SLICE,
    bestMoment,
    likenessByMoment,
    rankSourceMoment,
    readVectorsQuietly,
    vectorOfMoment,
    type MomentRanking,
} from "./lookService";
import { lookupMediaReads } from "./mediaService";
import { askAboutPose, rankMoments, whoIs, type PoseRanking } from "./poseIndex";
import { spriteTileFile, spriteTileUrl } from "./spriteThumb";

/**
 * How many of the first pass's best are read in full for one match. A leap wants one item, not a
 * list, so it reads a fifth of what a list does: on cold disks each is a seek (§20).
 */
const LEAP_RESCORE_COUNT = 20;

/** The duplicate group each of these items is in, by item; one in none is absent. */
function* copiesReads(mediaIds: string[]): ReadPlan<Map<string, string>> {
    const groups = (yield* read("dupeGroupsContaining", mediaIds)).map((group) => group.id);
    const members = yield* read("dupeMembersOf", groups);

    return new Map(members.map((member) => [member.mediaId, member.groupId]));
}

/** These items and every member of every duplicate group they are in (§10). */
function* withCopiesReads(mediaIds: string[]): ReadPlan<Set<string>> {
    const groups = (yield* read("dupeGroupsContaining", mediaIds)).map((group) => group.id);
    const members = yield* read("dupeMembersOf", groups);

    return new Set([...mediaIds, ...members.map((member) => member.mediaId)]);
}

/** The first `count` of these items, in their order, that `query` allows this viewer. */
function* firstAllowedReads(
    order: readonly string[],
    query: MediaQuery,
    excluded: Set<string>,
    count: number,
    auth: AuthContext
): ReadPlan<string[]> {
    const found: string[] = [];

    for (let start = 0; start < order.length && found.length < count; start += SLICE) {
        const ids = order.slice(start, start + SLICE).filter((id) => !excluded.has(id));
        const rows = yield* read("matchingIds", query, auth.userId, auth.accessibleRootIds, ids);
        const allowed = new Set(rows.map((row) => row.id));

        // In the order given, which `matchingIds` does not promise to keep.
        for (const id of ids) {
            if (allowed.has(id) && found.length < count) found.push(id);
        }
    }

    return found;
}

function* askedReads(mediaId: string, skip: string[], auth: AuthContext) {
    const [source] = yield* lookupMediaReads([mediaId], auth);

    if (source === undefined) throw new NotFoundError("Media not found");

    const tags = yield* read("tagsForMedia", mediaId, auth.userId);
    const pose = (yield* read("mediaStages", mediaId)).find((row) => row.stage === "pose");

    return {
        source,
        poseRead: pose?.state === "done" || pose?.state === "empty",
        performers: tags
            .filter((tag) => tag.kind === "performer" && !tag.private)
            .map(({ tagId, name }) => ({ tagId, name })),
        excluded: yield* withCopiesReads([mediaId, ...skip]),
    };
}

/** An item and the moment of it that matched: -1 for a photograph. */
interface Found {
    id: string;
    atMs: number;
    /** Whose pose, where that was asked about. */
    who: string | null;
}

/** What to do with a question once it is known what it goes by. */
interface Order {
    /** Every item worth offering, best first as far as memory can say. */
    ids: string[];
    /** The few of them that may be shown, looked at properly and put in order. */
    settle: (ids: string[]) => Promise<Found[]>;
}

/** Each of these items against every moment it kept, best first; one with no file is left out. */
const byLook = ({ vector, ranking }: MomentRanking): Order => ({
    ids: Array.from(ranking.order, (position) => ranking.entries[position].mediaId),
    settle: async (ids) => {
        const scored = await Promise.all(
            ids.map(async (id) => {
                const file = await readVectorsQuietly(id);

                return file === null ? null : { id, who: null, ...bestMoment(file, vector) };
            })
        );

        return scored.filter((item) => item !== null).sort((a, b) => b.score - a.score);
    },
});

/** By the best body in each item. Nothing to read: every body is in memory. */
const byPose = ({ entries, starts, scores, best }: PoseRanking): Order => {
    const positions = [...entries.keys()].filter((i) => best[i] > -1);
    const found = new Map(positions.map((i) => [entries[i].mediaId, i]));

    return {
        ids: positions.sort((a, b) => best[b] - best[a]).map((i) => entries[i].mediaId),
        settle: async (ids) =>
            ids.map((id) => {
                const i = found.get(id) as number;
                const entry = entries[i];
                const body = scores
                    .subarray(starts[i], starts[i] + entry.atMs.length)
                    .indexOf(best[i]);

                return { id, atMs: entry.atMs[body], who: whoIs(entry, body) };
            }),
    };
};

/**
 * By both, of one moment: never the look of one and the pose of another.
 *
 * Memory has every body and only a brief version of how its moment looks, which says what is worth
 * reading. What is read is placed by its look in full, put on the brief ones' scale by how the two
 * compare over everything read.
 */
const byBoth = async (
    sourceId: string,
    vector: Float32Array,
    pose: PoseRanking
): Promise<Order> => {
    const { entries, starts, scores } = pose;
    const { brief, best, cost } = await rankMoments(sourceId, pose, vector);
    const found = new Map(entries.map((entry, i) => [entry.mediaId, i]));

    return {
        ids: [...entries.keys()]
            .filter((i) => best[i] < Infinity)
            .sort((a, b) => best[a] - best[b])
            .map((i) => entries[i].mediaId),
        settle: async (ids) => {
            const moments = (
                await Promise.all(
                    ids.map(async (id) => {
                        const i = found.get(id) as number;
                        const file = await readVectorsQuietly(id);
                        const likeness = file && likenessByMoment(file, vector);

                        return [...entries[i].atMs].flatMap((atMs, body) =>
                            likeness === null || scores[starts[i] + body] <= -1
                                ? []
                                : [{ i, body, atMs, look: likeness(atMs) }]
                        );
                    })
                )
            ).flat();
            const scale = lineThrough(
                moments.map(({ i, body, look }) => [look, brief[starts[i] + body]])
            );
            const settled = new Map<number, { cost: number; body: number; atMs: number }>();

            for (const { i, body, atMs, look } of moments) {
                const here = cost(scale(look), scores[starts[i] + body]);

                if (here < (settled.get(i)?.cost ?? Infinity)) {
                    settled.set(i, { cost: here, body, atMs });
                }
            }

            return [...settled]
                .sort(([, a], [, b]) => a.cost - b.cost)
                .map(([i, { body, atMs }]) => ({
                    id: entries[i].mediaId,
                    atMs,
                    who: whoIs(entries[i], body),
                }));
        },
    };
};

/** The straight line that best takes each first number to its second. */
const lineThrough = (pairs: [number, number][]): ((value: number) => number) => {
    const mean = (pick: 0 | 1): number =>
        pairs.reduce((sum, pair) => sum + pair[pick], 0) / pairs.length;
    const [x, y] = [mean(0), mean(1)];
    const spread = pairs.reduce((sum, pair) => sum + (pair[0] - x) ** 2, 0);
    const slope =
        spread > 0
            ? pairs.reduce((sum, pair) => sum + (pair[0] - x) * (pair[1] - y), 0) / spread
            : 1;

    return (value) => y + (value - x) * slope;
};

/**
 * Find and Leap (§5e "Find and leap"): what in other items of the same kind is most like a
 * moment of this one, by look, by how somebody in it is held, or both, narrowed by who is in them.
 *
 * A pose that cannot be asked about is left out and the answer says why, going by look instead.
 *
 * Leaves out the item's own copies, or it would offer the re-encode first every time, and
 * everywhere in `skip` with theirs, or a second leap would go straight back: B's nearest frame is
 * usually in A. Copies of each other are shown once. Ranked as a "more like this" is, on a reader
 * thread and a thousand items at a turn, so the process serves others meanwhile (§20).
 */
export const findMatches = async (
    mediaId: string,
    query: FindQuery,
    auth: AuthContext,
    signal?: AbortSignal
): Promise<FindMatches> => {
    const { source, performers, excluded, poseRead } = await runOffThread(
        askedReads(mediaId, query.skip, auth),
        signal
    );
    const atMs = source.kind === "video" ? (query.at ?? null) : null;
    const tile = atMs === null ? null : spriteTileFile(source.id, atMs);
    const asked = query.pose
        ? await askAboutPose(
              source.id,
              tile && tile.index * tile.intervalMs,
              query.who ?? null,
              poseRead
          )
        : null;
    const pose = asked === null || typeof asked === "string" ? null : asked;
    const order =
        pose === null
            ? byLook(await rankSourceMoment(source, atMs))
            : query.look
              ? await byBoth(source.id, vectorOfMoment(source, atMs), pose.ranking)
              : byPose(pose.ranking);
    const chosen = performers.filter((tag) => tag.tagId === query.performer);
    // Somebody else is somebody none of them is; the same may be any one of them.
    const people = query.person === "same" && chosen.length > 0 ? chosen : performers;
    const person = performers.length === 0 ? "any" : query.person;
    const allowed = mediaQuerySchema.parse({
        kind: source.kind,
        ...personFilter(
            person,
            people.map((tag) => tag.tagId)
        ),
    });
    const best = await order.settle(
        await runOffThread(
            firstAllowedReads(
                order.ids,
                allowed,
                excluded,
                Math.max(query.limit, LEAP_RESCORE_COUNT),
                auth
            ),
            signal
        )
    );
    const copies = await runOffThread(copiesReads(best.map((item) => item.id)), signal);
    const shown = new Set<string>();
    const kept = best
        .filter(({ id }) => {
            const group = copies.get(id) ?? id;

            return !shown.has(group) && shown.add(group);
        })
        .slice(0, query.limit);
    const items = new Map(
        (
            await runOffThread(
                lookupMediaReads(
                    kept.map((item) => item.id),
                    auth
                ),
                signal
            )
        ).map((item) => [item.id, item])
    );
    const pictured = (
        item: MediaListItem,
        at: number | null,
        crop: TileCrop = "square"
    ): Omit<FindMatch, "who"> => ({
        id: item.id,
        title: item.title,
        atMs: at,
        pictureUrl: (at === null ? null : spriteTileUrl(item.id, at, crop)) ?? item.coverUrl,
    });

    return {
        asked: pictured(source, atMs, "whole"),
        performers,
        person,
        used: {
            // Asked for neither, and nobody to go by: look is all that is left.
            look: query.look || (pose === null && (query.pose || person === "any")),
            pose: pose !== null,
        },
        poseLeftOut: typeof asked === "string" ? asked : null,
        people: pose?.people ?? [],
        matches: kept.flatMap(({ id, atMs: at, who }) => {
            const item = items.get(id);

            return item === undefined ? [] : [{ ...pictured(item, at < 0 ? null : at), who }];
        }),
    };
};
