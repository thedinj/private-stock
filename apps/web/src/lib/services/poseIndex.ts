import * as path from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";

import {
    POSE_JOINTS,
    POSE_LOG_REL_PATH,
    POSE_LOOK_DIMS,
    askPose,
    bodyBox,
    decodePoseLog,
    emptyPoseScores,
    fusePoseScores,
    isComparable,
    poseJointsOf,
    scorePoses,
    type PoseEntry,
    type PosePerson,
} from "@private-stock/core";
import { briefLook, loadConfig } from "@private-stock/core/server";

import { createTtlCache } from "../ttlCache";
import { createLogIndex } from "./logIndex";

/**
 * Every body the `pose` stage has read, in memory, and how alike each is held to one of them
 * (§5e "Same pose").
 *
 * **Memory.** 119 bytes a body, more than half of it how its moment looks: ~70 MB for the
 * production library's half a million or so, held only while somebody is about. Bodies
 * showing too little to be compared are not kept.
 */

/**
 * Smaller than the looks' chunk, since each body is looked over as it is read: ~80 ms a turn on the
 * desktop. The longest film's bodies are under one MB.
 */
const CHUNK_BYTES = 2 * 1024 * 1024;

const { ready, keep } = createLogIndex<PoseEntry>((bytes) => {
    const { records, length } = decodePoseLog(bytes);

    return { entries: records.map(comparableOnly), length };
}, CHUNK_BYTES);

export const keepPoseIndex = keep;

const comparableOnly = (entry: PoseEntry): PoseEntry => {
    const kept = [...entry.atMs.keys()].filter((body) =>
        isComparable(poseJointsOf(entry, body), entry.aspect)
    );
    const width = POSE_JOINTS * 3;
    const joints = new Uint8Array(kept.length * width);

    const looks = new Int8Array(kept.length * POSE_LOOK_DIMS);

    kept.forEach((body, i) => {
        joints.set(entry.joints.subarray(body * width, (body + 1) * width), i * width);
        looks.set(
            entry.looks.subarray(body * POSE_LOOK_DIMS, (body + 1) * POSE_LOOK_DIMS),
            i * POSE_LOOK_DIMS
        );
    });

    return { ...entry, atMs: Int32Array.from(kept, (body) => entry.atMs[body]), joints, looks };
};

/**
 * How many items must have been read before a pose is matched at all: as many as the trial
 * searched, whose results are the only ones known to be worth having. Fewer, and every match would
 * come from the same few items.
 */
export const POSE_ITEMS_MIN = 700;

/** How many bodies are scored between turns (§20): ~10-20 ms. */
const BODIES_PER_TURN = 20_000;

/** Every body scored against one, by item. */
export interface PoseRanking {
    entries: PoseEntry[];
    /** Where each entry's bodies start in `scores`. */
    starts: Uint32Array;
    /** By body, higher the better; -1 for one there is no comparing. */
    scores: Float32Array;
    /** By entry: its best body's score. */
    best: Float32Array;
}

/** Go through every item, giving others a turn each `BODIES_PER_TURN` bodies (§20). */
const eachInTurns = async (
    entries: PoseEntry[],
    visit: (entry: PoseEntry, i: number) => void
): Promise<void> => {
    let turn = 0;

    for (let i = 0; i < entries.length; i += 1) {
        visit(entries[i], i);
        turn += entries[i].atMs.length;

        if (turn >= BODIES_PER_TURN) {
            turn = 0;
            await nextTurn();
        }
    }
};

const bestOfEach = (
    { entries, starts }: Pick<PoseRanking, "entries" | "starts">,
    scores: Float32Array
) =>
    Float32Array.from(entries, (entry, i) => {
        let top = -1;

        for (let body = 0; body < entry.atMs.length; body += 1) {
            top = Math.max(top, scores[starts[i] + body]);
        }

        return top;
    });

/** A question asked again: another try at a leap, or the tray after one. */
const rankings = createTtlCache<PoseRanking>(10 * 60_000, 4);

const rankPoses = async (
    entries: PoseEntry[],
    joints: Float32Array,
    aspect: number
): Promise<PoseRanking> => {
    const starts = new Uint32Array(entries.length);
    let bodies = 0;

    entries.forEach((entry, i) => {
        starts[i] = bodies;
        bodies += entry.atMs.length;
    });

    const question = askPose(joints, aspect);
    const raw = emptyPoseScores(question, bodies);

    await eachInTurns(entries, (entry, i) => scorePoses(question, entry, starts[i], raw));

    const scores = fusePoseScores(raw);

    return { entries, starts, scores, best: bestOfEach({ entries, starts }, scores) };
};

const lookLikeness = (looks: Int8Array, body: number, asked: Int8Array): number => {
    // By the array's own length: bundled, an imported constant is looked up at every step.
    const size = asked.length;
    const start = body * size;
    let dot = 0;
    let own = 0;

    for (let i = 0; i < size; i += 1) {
        const value = looks[start + i];

        dot += value * asked[i];
        own += value * value;
    }

    // No look was kept for it: like nothing.
    return own === 0 ? -1 : dot / Math.sqrt(own);
};

/** How many of `sorted`, lowest first, are better than `score`. */
const placing = (sorted: Float32Array, score: number): number => {
    let low = 0;
    let high = sorted.length;

    while (low < high) {
        const middle = (low + high) >> 1;

        if (sorted[middle] <= score) low = middle + 1;
        else high = middle;
    }

    return sorted.length - low;
};

/** The lowest score that has no more than `place` better than it. */
const scoreAt = (sorted: Float32Array, place: number): number =>
    sorted[sorted.length - 1 - place] ?? -1;

export interface MomentRanks {
    /** The bodies of an item, by how like its brief look is to the one asked about. */
    brief: Float32Array;
    /** The least cost any moment of an item has, by entry; infinite where there is none. */
    best: Float64Array;
    /** What a moment costs: lower is better. */
    cost: (look: number, pose: number) => number;
}

/**
 * Every body by its pose and its moment's look together: a moment is as good as the worse of its
 * two placings among the library's items, so a perfect look cannot carry a wrong pose. Their sum
 * settles ties. As the blind round judged it, but for looks being brief (`briefLook`).
 */
export const rankMoments = async (
    sourceId: string,
    pose: PoseRanking,
    look: Float32Array
): Promise<MomentRanks> => {
    const { entries, starts, scores } = pose;
    const asked = briefLook(look);
    const length = Math.hypot(...asked);
    const brief = new Float32Array(scores.length);

    await eachInTurns(entries, (entry, i) => {
        for (let body = 0; body < entry.atMs.length; body += 1) {
            brief[starts[i] + body] = lookLikeness(entry.looks, body, asked) / length;
        }
    });

    const others = (best: Float32Array): Float32Array =>
        best.filter((score, i) => score > -1 && entries[i].mediaId !== sourceId).sort();
    const looks = others(bestOfEach(pose, brief));
    const poses = others(pose.best);
    const cost = (lookScore: number, poseScore: number): number => {
        const byLook = placing(looks, lookScore);
        const byPose = placing(poses, poseScore);

        return Math.max(byLook, byPose) + (byLook + byPose) / 1e5;
    };
    const best = new Float64Array(entries.length).fill(Infinity);

    await eachInTurns(entries, (entry, i) => {
        let floor = -1;

        for (let body = 0; body < entry.atMs.length; body += 1) {
            const score = scores[starts[i] + body];

            // Its pose alone already places it behind the item's best: most of them.
            if (score <= -1 || score < floor) continue;

            const here = cost(brief[starts[i] + body], score);

            if (here < best[i]) {
                best[i] = here;
                floor = scoreAt(poses, Math.floor(here));
            }
        }
    });

    return { brief, best, cost };
};

/** The middle of a body, which is how one is named: it holds from one moment to the next. */
export const whoIs = (entry: PoseEntry, body: number): string => {
    const { x, y, width, height } = bodyBox(poseJointsOf(entry, body));

    return `${(x + width / 2).toFixed(3)},${(y + height / 2).toFixed(3)}`;
};

const apartFrom = (who: string, other: string): number => {
    const [x, y] = who.split(",").map(Number);
    const [ox, oy] = other.split(",").map(Number);

    return Math.hypot(x - ox, y - oy);
};

export interface AskedPose {
    /** Everybody in the frame whose pose can be asked about, the most prominent first. */
    people: PosePerson[];
    ranking: PoseRanking;
}

/**
 * The people in one stored frame, and every body ranked by how like the chosen one's it is held.
 * Or why there is no asking: too little of the library has been read, this item has not, or
 * nobody shows clearly.
 *
 * @param atMs - The stored frame's own moment, or null for a photograph.
 * @param who - Near whom to look for the person meant; the most prominent without one.
 * @param read - Whether the stage has been over this item, whatever it found.
 */
export const askAboutPose = async (
    mediaId: string,
    atMs: number | null,
    who: string | null,
    read: boolean
): Promise<AskedPose | "early" | "unread" | "none"> => {
    const index = await ready(path.join(loadConfig().dataDir, POSE_LOG_REL_PATH));

    if (index.entries.length < POSE_ITEMS_MIN) return "early";
    if (!read) return "unread";

    const position = index.positions.get(mediaId);

    if (position === undefined) return "none";

    const entry = index.entries[position];
    const people = [...entry.atMs.keys()]
        .filter((body) => entry.atMs[body] === (atMs ?? -1))
        .map((body) => ({
            body,
            who: whoIs(entry, body),
            box: bodyBox(poseJointsOf(entry, body)),
        }))
        .sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height);

    if (people.length === 0) return "none";

    const chosen =
        who === null
            ? people[0]
            : people.reduce((near, person) =>
                  apartFrom(who, person.who) < apartFrom(who, near.who) ? person : near
              );
    const key = `${mediaId}|${chosen.body}|${index.version}`;
    let ranking = rankings.peek(key);

    if (ranking === undefined) {
        ranking = await rankPoses(index.entries, poseJointsOf(entry, chosen.body), entry.aspect);
        rankings.set(key, ranking);
    }

    return {
        people: people.map((person) => ({
            who: person.who,
            box: person.box,
            asked: person === chosen,
        })),
        ranking,
    };
};
