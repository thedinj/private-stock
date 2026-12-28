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
import type { LookRanking } from "./lookIndex";
import { SLICE, bestMoment, rankSourceMoment, readVectorsQuietly } from "./lookService";
import { lookupMediaReads } from "./mediaService";
import { spriteTileUrl } from "./spriteThumb";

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

/**
 * The best `count` items of a ranking, in its order, that `query` allows this viewer and that are
 * not `excluded`.
 */
function* bestByLookReads(
    ranking: LookRanking,
    query: MediaQuery,
    excluded: Set<string>,
    count: number,
    auth: AuthContext
): ReadPlan<string[]> {
    const found: string[] = [];

    for (let start = 0; start < ranking.order.length && found.length < count; start += SLICE) {
        const ids = [...ranking.order.subarray(start, start + SLICE)]
            .map((position) => ranking.entries[position].mediaId)
            .filter((id) => !excluded.has(id));
        const rows = yield* read("matchingIds", query, auth.userId, auth.accessibleRootIds, ids);
        const allowed = new Set(rows.map((row) => row.id));

        // In the ranking's order, which `matchingIds` does not promise to keep.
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

    return {
        source,
        performers: tags
            .filter((tag) => tag.kind === "performer" && !tag.private)
            .map(({ tagId, name }) => ({ tagId, name })),
        excluded: yield* withCopiesReads([mediaId, ...skip]),
    };
}

/** Each of these items against every moment it kept, best first; one with no file is left out. */
const rescoredInFull = async (
    mediaIds: string[],
    vector: Float32Array
): Promise<{ id: string; score: number; atMs: number }[]> => {
    const scored = await Promise.all(
        mediaIds.map(async (id) => {
            const file = await readVectorsQuietly(id);

            return file === null ? null : { id, ...bestMoment(file, vector) };
        })
    );

    return scored.filter((item) => item !== null).sort((a, b) => b.score - a.score);
};

/**
 * Find and Leap (§5e "Find and leap"): what in other items of the same kind looks most like a
 * moment of this one, narrowed by who is in them.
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
    const { source, performers, excluded } = await runOffThread(
        askedReads(mediaId, query.skip, auth),
        signal
    );
    const { atMs, vector, ranking } = await rankSourceMoment(source, query.at ?? null);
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
    const best = await rescoredInFull(
        await runOffThread(
            bestByLookReads(
                ranking,
                allowed,
                excluded,
                Math.max(query.limit, LEAP_RESCORE_COUNT),
                auth
            ),
            signal
        ),
        vector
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
    ): FindMatch => ({
        id: item.id,
        title: item.title,
        atMs: at,
        pictureUrl: (at === null ? null : spriteTileUrl(item.id, at, crop)) ?? item.coverUrl,
    });

    return {
        asked: pictured(source, atMs, "whole"),
        performers,
        person,
        matches: kept.flatMap(({ id, atMs: at }) => {
            const item = items.get(id);

            return item === undefined ? [] : [pictured(item, at < 0 ? null : at)];
        }),
    };
};
