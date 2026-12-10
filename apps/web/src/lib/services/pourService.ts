import {
    effectiveTimeZone,
    LOVED_GROUP,
    LOVED_NOT_LATELY_DAYS,
    POUR_KEEP_DAYS,
    POUR_MIX,
    POUR_SIZE,
    pourEntriesSchema,
    SETTING_KEYS,
    throttleSettingsSchema,
    type MediaQuery,
    type PourEntry,
    type PourItem,
    type PourReason,
    type PourResponse,
} from "@private-stock/core";
import {
    pourRepo,
    read,
    runOffThread,
    settingRepo,
    tagRepo,
    type ReadPlan,
} from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import { listPage } from "./mediaService";
import { roomOf } from "./room";

/**
 * The daily pour (§14j): an evening's worth of videos, dealt once a day for each person in each
 * room, each with the reason it was poured.
 *
 * Dealt the first time a day's pour is asked for and stored (`DailyPour`), so it holds still while
 * it is watched -- dealt again, every item tasted would leave "never opened" and the set would
 * reshuffle under the person watching it. The reasons are explicit rules about the viewer's own
 * history, never a guess at their taste (§5e "Ruled out").
 */

/** The household's day, in the zone the pipeline's hours are kept in (§7c). */
export const todayIn = (timeZone: string, at: Date = new Date()): string =>
    // `en-CA` writes a date as YYYY-MM-DD.
    new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(at);

const householdToday = (): string => {
    const throttle = throttleSettingsSchema.safeParse(settingRepo.get(SETTING_KEYS.throttle, {}));

    return todayIn(effectiveTimeZone(throttle.success ? throttle.data.timeZone : null));
};

/** The day `count` days before `day`, for pruning. Calendar arithmetic, in UTC to avoid DST. */
const daysBefore = (day: string, count: number): string => {
    const date = new Date(`${day}T00:00:00Z`);

    date.setUTCDate(date.getUTCDate() - count);

    return date.toISOString().slice(0, 10);
};

/** A seed per person, room and day: the same deal for two tabs, a new one tomorrow. */
export const pourSeed = (userId: string, domain: string, day: string): number => {
    let hash = 2166136261;

    for (const char of `${userId}:${domain}:${day}`) {
        hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    }

    return (hash >>> 0) % 1_000_000;
};

/** A small seeded generator, for choosing performers the same way twice. */
const generator = (seed: number): (() => number) => {
    let state = seed || 1;

    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;

        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
};

type Bucket = { reason: PourReason; ids: string[]; tagIds?: string[] };

/**
 * Spreads the buckets through the evening rather than pouring them in blocks: each item is
 * placed at its fraction of the way through its own bucket, and the pour is read in that order.
 * Twelve never-opened and two at random come out as one never-opened in every few, and the two
 * chances near a third and two thirds of the way.
 */
export const interleave = (buckets: { entries: Omit<PourEntry, "seenAt">[] }[]) =>
    buckets
        .flatMap((bucket, b) =>
            bucket.entries.map((entry, k) => ({
                entry,
                at: (k + 0.5) / bucket.entries.length,
                b,
            }))
        )
        .sort((x, y) => x.at - y.at || x.b - y.b)
        .map(({ entry }) => entry);

/**
 * Chooses the pour from what each reason offers: each up to its share (`POUR_MIX`), an item
 * once, the shortfall topped up from the spares in order -- each under its own reason, so an item
 * drawn at random is never said to be unopened.
 */
export const compose = (
    buckets: Bucket[],
    spare: { reason: "neverOpened" | "chance"; ids: string[] }[]
): Omit<PourEntry, "seenAt">[] => {
    const taken = new Set<string>();
    const chosen: { entries: Omit<PourEntry, "seenAt">[] }[] = [];

    for (const bucket of buckets) {
        const entries: Omit<PourEntry, "seenAt">[] = [];

        bucket.ids.forEach((id, i) => {
            if (entries.length >= POUR_MIX[bucket.reason] || taken.has(id)) return;

            taken.add(id);
            entries.push({
                mediaId: id,
                reason: bucket.reason,
                ...(bucket.tagIds?.[i] ? { tagId: bucket.tagIds[i] } : {}),
            });
        });
        chosen.push({ entries });
    }

    const count = chosen.reduce((sum, bucket) => sum + bucket.entries.length, 0);
    let added = 0;

    for (const { reason, ids } of spare) {
        const into = chosen[buckets.findIndex((bucket) => bucket.reason === reason)];

        for (const id of ids) {
            if (count + added >= POUR_SIZE) break;
            if (taken.has(id)) continue;

            taken.add(id);
            into?.entries.push({ mediaId: id, reason });
            added += 1;
        }
    }

    return interleave(chosen);
};

function* dealReads(auth: AuthContext, seed: number): ReadPlan<Omit<PourEntry, "seenAt">[]> {
    const query = (partial: Partial<MediaQuery>): MediaQuery =>
        ({
            kind: "video",
            sort: "random",
            direction: "desc",
            page: 0,
            limit: POUR_SIZE,
            ...partial,
        }) as MediaQuery;
    const take = (partial: Partial<MediaQuery>, count: number, salt: number) =>
        read(
            "shuffledIds",
            query(partial),
            auth.userId,
            auth.accessibleRootIds,
            count,
            (seed + salt * 7919) % 1_000_000
        );

    // Twice the share, so what the other reasons fall short of can be made up from here.
    const never = yield* take({ watched: "never" }, POUR_SIZE * 2, 1);
    const loved = yield* take(
        { groups: [LOVED_GROUP], notSeenFor: LOVED_NOT_LATELY_DAYS },
        POUR_MIX.lovedNotLately,
        2
    );

    // Two or three performers, never opened of theirs first.
    const random = generator(seed);
    const performers = (yield* read(
        "lovedColdPerformers",
        auth.userId,
        auth.accessibleRootIds,
        LOVED_NOT_LATELY_DAYS
    ))
        .map((id) => ({ id, at: random() }))
        .sort((a, b) => a.at - b.at)
        .slice(0, 3)
        .map(({ id }) => id);
    const performerIds: string[] = [];
    const performerTags: string[] = [];

    for (const [i, tagId] of performers.entries()) {
        const share = Math.ceil(
            (POUR_MIX.performer - performerIds.length) / (performers.length - i)
        );
        const ids = yield* take({ tags: [tagId], watched: "never" }, share, 3 + i);

        performerIds.push(...ids);
        performerTags.push(...ids.map(() => tagId));
    }

    const started = yield* take({ watched: "started" }, POUR_MIX.started, 7);
    const chance = yield* take({}, POUR_MIX.chance + POUR_SIZE, 8);

    return compose(
        [
            { reason: "neverOpened", ids: never },
            { reason: "lovedNotLately", ids: loved },
            { reason: "performer", ids: performerIds, tagIds: performerTags },
            { reason: "started", ids: started },
            { reason: "chance", ids: chance },
        ],
        [
            { reason: "neverOpened", ids: never },
            { reason: "chance", ids: chance },
        ]
    );
}

function* itemsReads(entries: PourEntry[], auth: AuthContext): ReadPlan<PourItem[]> {
    const rows = yield* read(
        "listByIds",
        entries.map((entry) => entry.mediaId),
        auth.userId,
        auth.accessibleRootIds
    );
    const tiles = new Map((yield* listPage(rows, auth.userId)).map((item) => [item.id, item]));
    const names = new Map<string, string>();
    const seenNow = pourRepo.lastViewed(
        auth.userId,
        entries.map((entry) => entry.mediaId)
    );

    for (const entry of entries) {
        if (entry.tagId && !names.has(entry.tagId)) {
            const tag = tagRepo.findById(entry.tagId);

            if (tag) names.set(entry.tagId, tag.name);
        }
    }

    return entries.map((entry) => ({
        item: tiles.get(entry.mediaId) ?? null,
        mediaId: entry.mediaId,
        reason: entry.reason,
        tagId: entry.tagId ?? null,
        tagName: entry.tagId ? (names.get(entry.tagId) ?? null) : null,
        seenAt: entry.seenAt,
        /**
         * A view or a taste moves "last viewed". A rating counts only for what was poured as
         * never opened, which had none when it was poured; anything else may have been rated
         * long before -- that is why it was loved.
         */
        touched:
            (seenNow.get(entry.mediaId) ?? null) !== entry.seenAt ||
            (entry.reason === "neverOpened" && (tiles.get(entry.mediaId)?.rating ?? null) !== null),
    }));
}

const stored = (userId: string, domain: string, day: string): PourEntry[] | null => {
    const json = pourRepo.find(userId, domain, day);

    if (json === undefined) return null;

    const parsed = pourEntriesSchema.safeParse(JSON.parse(json));

    return parsed.success ? parsed.data : [];
};

/** Today's pour in the request's room, dealt now if it has not been yet. */
export const getPour = async (auth: AuthContext): Promise<PourResponse> => {
    const domain = roomOf(auth);
    const today = householdToday();
    let entries = stored(auth.userId, domain, today);

    if (entries === null) {
        const dealt = await runOffThread(dealReads(auth, pourSeed(auth.userId, domain, today)));
        const seen = pourRepo.lastViewed(
            auth.userId,
            dealt.map((entry) => entry.mediaId)
        );

        pourRepo.save(
            auth.userId,
            domain,
            today,
            JSON.stringify(
                dealt.map((entry) => ({ ...entry, seenAt: seen.get(entry.mediaId) ?? null }))
            )
        );
        pourRepo.pruneBefore(auth.userId, domain, daysBefore(today, POUR_KEEP_DAYS - 1));
        // Read back rather than trusted: a second tab may have dealt first, and its pour stands.
        entries = stored(auth.userId, domain, today) ?? [];
    }

    return { day: today, items: await runOffThread(itemsReads(entries, auth)) };
};
