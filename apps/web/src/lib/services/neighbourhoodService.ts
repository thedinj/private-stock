import {
    NotFoundError,
    RING_CHILDREN,
    RING_SIZE,
    pickNeighbours,
    type MediaKind,
    type Neighbourhood,
    type NeighbourCandidate,
    type NeighbourhoodMode,
    type NeighbourNode,
    type ScoredNeighbour,
} from "@private-stock/core";
import { read, runOffThread, type ReadPlan } from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import type { LookRanking } from "./lookIndex";
import {
    bestByLookReads,
    matchedMoment,
    rankRepresentativeInSteps,
    rankSourceMomentInSteps,
    withCopiesReads,
} from "./lookService";
import { lookupMediaReads } from "./mediaService";
import { spriteTileUrl } from "./spriteThumb";

/**
 * The neighbourhood (§5e "The jump and the neighbourhood"): rings of what is near a moment, by
 * look, by tags, or both -- scored by `pickNeighbours`, whose weights are the ones to tune.
 *
 * The first ring is the centre's moment ranked over the whole library, its look candidates read
 * in full for where each matches. The second is each first-ring item's own nearest, ranked
 * against one of its representative moments in memory: eight more rankings, and no disk reads.
 *
 * **The statements run on a reader thread, the rankings here, in turn** (§20 "Reads off the
 * thread"). Each ranking is the whole library scored in memory, ~0.2 s of CPU on the NAS; done
 * back to back, with the statements between them inline, a neighbourhood was one 0.6-2.9 s pause
 * of every request (2026-11-29). Now the statements wait on a reader and each ranking is scored a
 * thousand items at a turn (`rankLookInSteps`), so the process serves what queued meanwhile.
 */

/** How many of the best look matches are considered beside the items sharing tags. */
const LOOK_POOL = 60;
/** The same, for each node of the second ring. */
const CHILD_LOOK_POOL = 24;

/** Rank of every item in a ranking, as a fraction: 1 for the best match, 0 for the worst. */
const percentiles = (ranking: LookRanking): Map<string, number> => {
    const last = Math.max(1, ranking.order.length - 1);
    const out = new Map<string, number>();

    ranking.order.forEach((position, rank) => {
        out.set(ranking.entries[position].mediaId, 1 - rank / last);
    });

    return out;
};

/** The first pass's moment for each item: where its best representative is. */
const firstPassMoments = (ranking: LookRanking): Map<string, number> =>
    new Map(ranking.entries.map((entry, position) => [entry.mediaId, ranking.atMs[position]]));

/** Look matches and tag matches together, as candidates for `pickNeighbours`. */
function* candidatesReads(
    mediaId: string,
    kind: MediaKind,
    ranking: LookRanking,
    excluded: Set<string>,
    lookPool: number,
    auth: AuthContext
): ReadPlan<NeighbourCandidate[]> {
    const rank = percentiles(ranking);
    const byId = new Map<string, NeighbourCandidate>();
    const blank = (id: string): NeighbourCandidate => ({
        mediaId: id,
        lookPercentile: rank.get(id) ?? 0,
        performer: 0,
        source: 0,
        keyword: 0,
    });

    for (const id of yield* bestByLookReads(ranking, kind, excluded, lookPool, auth)) {
        byId.set(id, blank(id));
    }

    const sharing = yield* read("sharingTags", mediaId, kind, auth.userId, auth.accessibleRootIds);

    for (const row of sharing) {
        if (excluded.has(row.mediaId)) continue;

        byId.set(row.mediaId, {
            ...(byId.get(row.mediaId) ?? blank(row.mediaId)),
            performer: row.performer,
            source: row.source,
            keyword: row.keyword,
        });
    }

    return [...byId.values()];
}

function* centreRow(mediaId: string, auth: AuthContext) {
    const [row] = yield* read("listByIds", [mediaId], auth.userId, auth.accessibleRootIds);

    return row;
}

function* tilesReads(ids: string[], centreId: string, auth: AuthContext) {
    const items = yield* lookupMediaReads(ids, auth);
    const centreTags = yield* read("tagsForMedia", centreId, auth.userId);

    return { items, centreTags };
}

interface Placed {
    scored: ScoredNeighbour;
    atMs: number | null;
}

export const neighbourhood = async (
    mediaId: string,
    atMs: number | null,
    mode: NeighbourhoodMode,
    auth: AuthContext,
    signal?: AbortSignal
): Promise<Neighbourhood> => {
    const source = await runOffThread(centreRow(mediaId, auth), signal);

    if (source === undefined) throw new NotFoundError("Media not found");

    const { atMs: centreAt, vector, ranking } = await rankSourceMomentInSteps(source, atMs);
    const kind = source.kind;
    const excluded = await runOffThread(withCopiesReads([mediaId]), signal);
    const ring = pickNeighbours(
        await runOffThread(
            candidatesReads(mediaId, kind, ranking, excluded, LOOK_POOL, auth),
            signal
        ),
        mode,
        RING_SIZE
    );

    // Read in full, for the moment each one matches the centre at: seven small reads.
    const first: Placed[] = ring.map((scored) => ({
        scored,
        atMs: kind === "video" ? matchedMoment(scored.mediaId, vector) : null,
    }));

    // Nothing shown twice, and no copy of anything shown.
    const shown = new Set([
        ...excluded,
        ...(await runOffThread(withCopiesReads(ring.map((n) => n.mediaId)), signal)),
    ]);
    const children: Placed[][] = [];

    // One at a time: each ring's picks are left out of the next.
    for (const { scored, atMs: at } of first) {
        const childRanking = await rankRepresentativeInSteps(scored.mediaId, at);

        if (childRanking === null) {
            children.push([]);
            continue;
        }

        const moments = firstPassMoments(childRanking);
        const picked = pickNeighbours(
            await runOffThread(
                candidatesReads(scored.mediaId, kind, childRanking, shown, CHILD_LOOK_POOL, auth),
                signal
            ),
            mode,
            RING_CHILDREN
        );

        for (const child of picked) shown.add(child.mediaId);

        children.push(
            picked.map((child) => {
                const moment = moments.get(child.mediaId);

                return {
                    scored: child,
                    atMs: kind === "video" && moment !== undefined && moment >= 0 ? moment : null,
                };
            })
        );
    }

    const ids = [mediaId, ...[...first, ...children.flat()].map((entry) => entry.scored.mediaId)];
    const tiles = await runOffThread(tilesReads(ids, mediaId, auth), signal);
    const items = new Map(tiles.items.map((item) => [item.id, item]));
    const node = (id: string, at: number | null, reasons: ScoredNeighbour["reasons"]) => {
        const item = items.get(id);

        return item === undefined
            ? null
            : ({
                  id,
                  atMs: at,
                  title: item.title,
                  thumbUrl: at === null ? null : spriteTileUrl(id, at, "square"),
                  coverUrl: item.coverUrl,
                  rating: item.rating,
                  reasons,
              } satisfies NeighbourNode);
    };
    const centre = node(mediaId, centreAt, []);

    // Read as visible at the start; it can only have gone in the moments since.
    if (centre === null) throw new NotFoundError("Media not found");

    const { centreTags } = tiles;

    return {
        centre,
        ring: first.flatMap(({ scored, atMs: at }, i) => {
            const own = node(scored.mediaId, at, scored.reasons);

            return own === null
                ? []
                : [
                      {
                          ...own,
                          children: children[i]
                              .map((child) =>
                                  node(child.scored.mediaId, child.atMs, child.scored.reasons)
                              )
                              .filter((child): child is NeighbourNode => child !== null),
                      },
                  ];
        }),
        centreHasTags: centreTags.length > 0,
        centreHasPerformer: centreTags.some((tag) => tag.kind === "performer"),
    };
};
