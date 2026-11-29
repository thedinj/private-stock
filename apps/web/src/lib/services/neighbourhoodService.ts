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
import { tagRepo } from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import type { LookRanking } from "./lookIndex";
import {
    bestByLook,
    matchedMoment,
    rankMoment,
    rankRepresentative,
    withCopies,
} from "./lookService";
import { lookupMedia } from "./mediaService";
import { spriteTileUrl } from "./spriteThumb";

/**
 * The neighbourhood (§5e "The jump and the neighbourhood"): rings of what is near a moment, by
 * look, by tags, or both -- scored by `pickNeighbours`, whose weights are the ones to tune.
 *
 * The first ring is the centre's moment ranked over the whole library, its look candidates read
 * in full for where each matches. The second is each first-ring item's own nearest, ranked
 * against one of its representative moments in memory: eight more rankings, and no disk reads.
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
const candidatesFor = (
    mediaId: string,
    kind: MediaKind,
    ranking: LookRanking,
    rank: Map<string, number>,
    excluded: Set<string>,
    lookPool: number,
    auth: AuthContext
): NeighbourCandidate[] => {
    const byId = new Map<string, NeighbourCandidate>();
    const blank = (id: string): NeighbourCandidate => ({
        mediaId: id,
        lookPercentile: rank.get(id) ?? 0,
        performer: 0,
        source: 0,
        keyword: 0,
    });

    for (const id of bestByLook(ranking, kind, excluded, lookPool, auth)) {
        byId.set(id, blank(id));
    }

    for (const row of tagRepo.sharingTags(mediaId, kind, auth.userId, auth.accessibleRootIds)) {
        if (excluded.has(row.mediaId)) continue;

        byId.set(row.mediaId, {
            ...(byId.get(row.mediaId) ?? blank(row.mediaId)),
            performer: row.performer,
            source: row.source,
            keyword: row.keyword,
        });
    }

    return [...byId.values()];
};

interface Placed {
    scored: ScoredNeighbour;
    atMs: number | null;
}

export const neighbourhood = (
    mediaId: string,
    atMs: number | null,
    mode: NeighbourhoodMode,
    auth: AuthContext
): Neighbourhood => {
    const { source, atMs: centreAt, vector, ranking } = rankMoment(mediaId, atMs, auth);
    const kind = source.kind;
    const excluded = withCopies([mediaId]);
    const ring = pickNeighbours(
        candidatesFor(mediaId, kind, ranking, percentiles(ranking), excluded, LOOK_POOL, auth),
        mode,
        RING_SIZE
    );

    // Read in full, for the moment each one matches the centre at: seven small reads.
    const first: Placed[] = ring.map((scored) => ({
        scored,
        atMs: kind === "video" ? matchedMoment(scored.mediaId, vector) : null,
    }));

    // Nothing shown twice, and no copy of anything shown.
    const shown = new Set([...excluded, ...withCopies(ring.map((n) => n.mediaId))]);
    const children = first.map(({ scored, atMs: at }): Placed[] => {
        const childRanking = rankRepresentative(scored.mediaId, at);

        if (childRanking === null) return [];

        const moments = firstPassMoments(childRanking);
        const picked = pickNeighbours(
            candidatesFor(
                scored.mediaId,
                kind,
                childRanking,
                percentiles(childRanking),
                shown,
                CHILD_LOOK_POOL,
                auth
            ),
            mode,
            RING_CHILDREN
        );

        for (const child of picked) shown.add(child.mediaId);

        return picked.map((child) => {
            const moment = moments.get(child.mediaId);

            return {
                scored: child,
                atMs: kind === "video" && moment !== undefined && moment >= 0 ? moment : null,
            };
        });
    });

    const ids = [mediaId, ...[...first, ...children.flat()].map((entry) => entry.scored.mediaId)];
    const items = new Map(lookupMedia(ids, auth).items.map((item) => [item.id, item]));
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

    // `rankMoment` checked it was visible; it can only have gone in the moments since.
    if (centre === null) throw new NotFoundError("Media not found");

    const centreTags = tagRepo.listForMedia(mediaId, auth.userId);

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
