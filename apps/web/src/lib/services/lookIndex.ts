import { setImmediate as nextTurn } from "node:timers/promises";

import { EMBED_DIMS, decodeRepresentatives, quantizedSimilarity } from "@private-stock/core";

import { createLogIndex } from "./logIndex";

/**
 * Every embedded item's representatives, in memory, for the first pass of a look (§5e
 * "Searching").
 *
 * Read from `embed/reps.log` (`logIndex`): up to eight representative moments an item find the
 * candidates, and only the best hundred are read in full afterwards (`lookService`).
 *
 * **Memory.** 512 bytes a representative, packed one item to an array: ~50 MB for the 13k-item
 * production library at up to eight each, ~41 MB as measured.
 */
export interface LookEntry {
    mediaId: string;
    /** Every representative's values, end to end, `EMBED_DIMS` apiece. */
    values: Int8Array;
    scales: Float32Array;
    /** Where each representative is in the item, or -1 for a photograph's. */
    atMs: Int32Array;
}

export const { ready: readyLookIndex, keep: keepLookIndex } = createLogIndex<LookEntry>((bytes) => {
    const { records, length } = decodeRepresentatives(bytes);
    const entries = records
        // A record of some other shape is a model this build does not search with.
        .filter(({ vectors }) => vectors.every(({ vector }) => vector.values.length === EMBED_DIMS))
        .map(({ mediaId, vectors }) => {
            const values = new Int8Array(vectors.length * EMBED_DIMS);

            vectors.forEach(({ vector }, i) => values.set(vector.values, i * EMBED_DIMS));

            return {
                mediaId,
                values,
                scales: Float32Array.from(vectors, ({ vector }) => vector.scale),
                atMs: Int32Array.from(vectors, ({ atMs }) => atMs ?? -1),
            };
        });

    return { entries, length };
});

/**
 * Every item in the index scored against a look, best first: the first pass (§5e).
 *
 * An item's score is its best representative's, and that representative's moment is where it
 * matched. Every item rather than a top few hundred, because what the rest of the query allows is
 * not known here: a look narrowed to one performer may have to walk far down the list to fill a
 * page. Positions into `entries`, which the ranking keeps a reference to so a reload of the
 * index cannot change what they point at.
 */
export interface LookRanking {
    entries: LookEntry[];
    /** Positions into `entries`, best match first. */
    order: Uint32Array;
    /** By position: the item's best score, and the moment it came from (-1 for none). */
    scores: Float32Array;
    atMs: Int32Array;
}

interface Scoring {
    entries: LookEntry[];
    query: Float32Array;
    scores: Float32Array;
    atMs: Int32Array;
}

const startScoring = (entries: LookEntry[], query: Float32Array): Scoring => ({
    entries,
    query,
    scores: new Float32Array(entries.length),
    atMs: new Int32Array(entries.length),
});

/** Score the entries at positions `from` up to `to`. */
const scoreRange = ({ entries, query, scores, atMs }: Scoring, from: number, to: number): void => {
    for (let position = from; position < to; position += 1) {
        const entry = entries[position];
        let best = -Infinity;
        let bestAt = -1;

        for (let i = 0; i < entry.scales.length; i += 1) {
            const score = quantizedSimilarity(query, entry.values, entry.scales[i], i * EMBED_DIMS);

            if (score > best) {
                best = score;
                bestAt = entry.atMs[i];
            }
        }

        scores[position] = best;
        atMs[position] = bestAt;
    }
};

const finishScoring = ({ entries, scores, atMs }: Scoring): LookRanking => {
    const order = Uint32Array.from(entries.keys()).sort((a, b) => scores[b] - scores[a]);

    return { entries, order, scores, atMs };
};

/**
 * How many items are scored between turns. The whole library is ~0.2-0.9 s on the NAS's CPU in
 * one go, and every request waits that long (2026-12-01); a thousand at a time is tens of ms.
 */
const ITEMS_PER_TURN = 1000;

/** Every item scored against `query`, a thousand at a turn. */
export const rankLookInSteps = async (
    entries: LookEntry[],
    query: Float32Array
): Promise<LookRanking> => {
    const scoring = startScoring(entries, query);

    for (let from = 0; from < entries.length; from += ITEMS_PER_TURN) {
        scoreRange(scoring, from, Math.min(entries.length, from + ITEMS_PER_TURN));
        await nextTurn();
    }

    return finishScoring(scoring);
};
