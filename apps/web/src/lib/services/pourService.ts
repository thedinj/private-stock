import {
    effectiveTimeZone,
    LOVED_GROUP,
    LOVED_NOT_LATELY_DAYS,
    POUR_KEEP_DAYS,
    POUR_MIX,
    POUR_SIZE,
    ConflictError,
    NotFoundError,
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
import { prepareLook } from "./lookService";
import { listMediaOffThread, listPage } from "./mediaService";
import { roomOf } from "./room";

/**
 * The daily pour (§14j): an evening's worth of videos, dealt once a day for each person in each
 * room, in sections -- each a different way into the library, with the reason it was poured.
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

type Bucket = { reason: PourReason; ids: string[]; tagIds?: string[]; likeId?: string };
type Dealt = Omit<PourEntry, "seenAt">;

/**
 * Chooses the pour from what each lens offers: each up to its share (`POUR_MIX`), an item once --
 * under the first lens that offered it, so the look's run stays whole -- and the shortfall made up
 * from the spares in order, each under its own reason, so an item drawn at random is never said
 * to be unopened.
 *
 * Poured in sections, a lens at a time, the sections in the day's own order (`random`): six that
 * look alike are worth watching together, and the mix is in the evening, not inside a minute.
 */
export const compose = (
    buckets: Bucket[],
    spare: { reason: "neverOpened" | "chance"; ids: string[] }[],
    random: () => number = Math.random
): Dealt[] => {
    const taken = new Set<string>();
    const sections: Dealt[][] = [];

    for (const bucket of buckets) {
        const entries: Dealt[] = [];

        bucket.ids.forEach((id, i) => {
            if (entries.length >= POUR_MIX[bucket.reason] || taken.has(id)) return;

            taken.add(id);
            entries.push({
                mediaId: id,
                reason: bucket.reason,
                ...(bucket.tagIds?.[i] ? { tagId: bucket.tagIds[i] } : {}),
                ...(bucket.likeId ? { likeId: bucket.likeId } : {}),
            });
        });
        sections.push(entries);
    }

    let count = sections.reduce((sum, section) => sum + section.length, 0);

    for (const { reason, ids } of spare) {
        const into = sections[buckets.findIndex((bucket) => bucket.reason === reason)];

        for (const id of ids) {
            if (count >= POUR_SIZE) break;
            if (taken.has(id)) continue;

            taken.add(id);
            into?.push({ mediaId: id, reason });
            count += 1;
        }
    }

    return sections
        .filter((section) => section.length > 0)
        .map((section) => ({ section, at: random() }))
        .sort((a, b) => a.at - b.at)
        .flatMap(({ section }) => section);
};

const videoQuery = (partial: Partial<MediaQuery>): MediaQuery =>
    ({
        kind: "video",
        sort: "random",
        direction: "desc",
        page: 0,
        limit: POUR_SIZE,
        ...partial,
    }) as MediaQuery;

const shuffled = (
    auth: AuthContext,
    seed: number,
    partial: Partial<MediaQuery>,
    count: number,
    salt: number
) =>
    read(
        "shuffledIds",
        videoQuery(partial),
        auth.userId,
        auth.accessibleRootIds,
        count,
        (seed + salt * 7919) % 1_000_000
    );

/** A few loved videos, in the day's order: the look lens tries them until one has been looked at. */
function* lookSourcesReads(auth: AuthContext, seed: number): ReadPlan<string[]> {
    return yield* shuffled(auth, seed, { groups: [LOVED_GROUP] }, 5, 9);
}

/**
 * The look lens: the videos nearest a loved one by look (§5e), the loved one itself left out.
 *
 * Asked of the same search the library's "more like this" uses. A loved video that has not been
 * through the embed stage yet is passed over for the next; none at all, and the lens is empty and
 * the others make up its share.
 */
const lookLens = async (
    auth: AuthContext,
    seed: number
): Promise<{ likeId: string; ids: string[] } | null> => {
    for (const likeId of await runOffThread(lookSourcesReads(auth, seed))) {
        const query = videoQuery({ like: likeId, sort: "look", limit: POUR_MIX.look * 2 });

        try {
            await prepareLook(query, auth);

            const { items } = await listMediaOffThread(query, auth);

            if (items.length > 0) return { likeId, ids: items.map((item) => item.id) };
        } catch (error) {
            // Not looked at yet: try the next. Anything else -- the look index unreadable, the
            // model not there -- costs the lens, never the evening.
            if (error instanceof ConflictError || error instanceof NotFoundError) continue;

            console.warn(`[pour] the look lens failed, poured without it: ${String(error)}`);

            return null;
        }
    }

    return null;
};

function* dealReads(
    auth: AuthContext,
    seed: number,
    look: { likeId: string; ids: string[] } | null
): ReadPlan<Dealt[]> {
    // Five times the share, so what the other lenses fall short of can be made up from here.
    const never = yield* shuffled(auth, seed, { watched: "never" }, POUR_MIX.neverOpened * 5, 1);
    const loved = yield* shuffled(
        auth,
        seed,
        { groups: [LOVED_GROUP], notSeenFor: LOVED_NOT_LATELY_DAYS },
        POUR_MIX.lovedNotLately,
        2
    );

    // One performer, the day's: never opened of theirs first, then the rest of theirs.
    const random = generator(seed);
    const cold = yield* read(
        "lovedColdPerformers",
        auth.userId,
        auth.accessibleRootIds,
        LOVED_NOT_LATELY_DAYS
    );
    const performer = cold.length > 0 ? cold[Math.floor(random() * cold.length)] : null;
    const performerIds =
        performer === null
            ? []
            : [
                  ...(yield* shuffled(
                      auth,
                      seed,
                      { tags: [performer], watched: "never" },
                      POUR_MIX.performer,
                      3
                  )),
                  ...(yield* shuffled(
                      auth,
                      seed,
                      { tags: [performer] },
                      POUR_MIX.performer * 2,
                      4
                  )),
              ];

    const chance = yield* shuffled(auth, seed, {}, POUR_MIX.chance + POUR_SIZE, 8);

    return compose(
        [
            { reason: "look", ids: look?.ids ?? [], likeId: look?.likeId },
            {
                reason: "performer",
                ids: performerIds,
                tagIds: performerIds.map(() => performer ?? ""),
            },
            { reason: "neverOpened", ids: never },
            { reason: "lovedNotLately", ids: loved },
            { reason: "chance", ids: chance },
        ],
        [
            { reason: "neverOpened", ids: never },
            { reason: "chance", ids: chance },
        ],
        random
    );
}

function* itemsReads(entries: PourEntry[], auth: AuthContext): ReadPlan<PourItem[]> {
    const likeIds = [...new Set(entries.flatMap((entry) => entry.likeId ?? []))];
    const rows = yield* read(
        "listByIds",
        [...entries.map((entry) => entry.mediaId), ...likeIds],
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
        likeTitle: entry.likeId ? (tiles.get(entry.likeId)?.title ?? null) : null,
        seenAt: entry.seenAt,
        /**
         * A view or a taste moves "last viewed". A rating counts only for what was poured as
         * never opened, which had none when it was poured; anything else may have been rated
         * long before.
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

/**
 * A day's pour in the request's room: today's, dealt now if it has not been, or one of the last
 * month's as it was poured. A past day with no pour is not found -- the past is not dealt after
 * the fact.
 */
export const getPour = async (auth: AuthContext, day?: string): Promise<PourResponse> => {
    const domain = roomOf(auth);
    const today = householdToday();
    const wanted = day ?? today;
    let entries = stored(auth.userId, domain, wanted);

    if (entries === null) {
        if (wanted !== today) {
            throw new NotFoundError(`No pour for ${wanted}`);
        }

        const seed = pourSeed(auth.userId, domain, today);
        const dealt = await runOffThread(dealReads(auth, seed, await lookLens(auth, seed)));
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

    return {
        day: wanted,
        today,
        items: await runOffThread(itemsReads(entries, auth)),
        days: pourRepo.days(auth.userId, domain),
    };
};
