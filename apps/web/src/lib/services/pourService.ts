import { randomUUID } from "node:crypto";

import {
    effectiveTimeZone,
    LOVED_GROUP,
    LOVED_NOT_LATELY_DAYS,
    POUR_KEEP,
    POUR_MIX,
    POUR_MORNING_HOUR,
    POUR_SIZE,
    ConflictError,
    NotFoundError,
    pourEntriesSchema,
    SETTING_KEYS,
    throttleSettingsSchema,
    type MediaQuery,
    type Pour,
    type PourEntry,
    type PourItem,
    type PourReason,
    type PourResponse,
    type PourStop,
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
 * The pour (§14j): an evening's worth of videos, dealt when somebody asks for one, in sections --
 * each a different way into the library, with the reason it was poured.
 *
 * Dealt when asked for, as often as that is, and stored (`Pour`), so it holds still while
 * it is watched -- dealt again, every item tasted would leave "never opened" and the set would
 * reshuffle under the person watching it. The reasons are explicit rules about the viewer's own
 * history, never a guess at their taste (§5e "Ruled out").
 */

/**
 * The evening an instant falls in, as the day it began in the household's zone (§7c): the hours
 * after midnight belong to the night before, until `POUR_MORNING_HOUR`.
 */
export const eveningIn = (timeZone: string, at: Date = new Date()): string =>
    // `en-CA` writes a date as YYYY-MM-DD.
    new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(at.getTime() - POUR_MORNING_HOUR * 3_600_000);

const householdZone = (): string => {
    const throttle = throttleSettingsSchema.safeParse(settingRepo.get(SETTING_KEYS.throttle, {}));

    return effectiveTimeZone(throttle.success ? throttle.data.timeZone : null);
};

/** A pour's seed, from its id: every pour draws differently. */
export const pourSeed = (id: string): number => {
    let hash = 2166136261;

    for (const char of id) {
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
 * What this evening's pours have already dealt, for the next to differ from: their videos are
 * left out, and the look's source and the performer are others where there are others.
 */
type Before = { mediaIds: Set<string>; likeIds: Set<string>; tagIds: Set<string> };

export const dealtBefore = (entries: PourEntry[]): Before => ({
    mediaIds: new Set(entries.map((entry) => entry.mediaId)),
    likeIds: new Set(entries.flatMap((entry) => entry.likeId ?? [])),
    tagIds: new Set(entries.flatMap((entry) => entry.tagId ?? [])),
});

/**
 * Chooses the pour from what each lens offers: each up to its share (`POUR_MIX`), an item once --
 * under the first lens that offered it, so the look's run stays whole -- and the shortfall made up
 * from the spares in order, each under its own reason, so an item drawn at random is never said
 * to be unopened. Nothing in `without` is poured.
 *
 * Poured in sections, a lens at a time, the sections in the pour's own order (`random`): six that
 * look alike are worth watching together, and the mix is in the evening, not inside a minute.
 */
export const compose = (
    buckets: Bucket[],
    spare: { reason: "neverOpened" | "chance"; ids: string[] }[],
    random: () => number = Math.random,
    without: ReadonlySet<string> = new Set()
): Dealt[] => {
    const taken = new Set<string>(without);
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

/**
 * A few loved videos, in the pour's order: the look lens tries them until one has been looked at.
 * The ones this evening has already poured by come last.
 */
function* lookSourcesReads(auth: AuthContext, seed: number, before: Before): ReadPlan<string[]> {
    const loved = yield* shuffled(
        auth,
        seed,
        { groups: [LOVED_GROUP] },
        LOOK_TRIES + before.likeIds.size,
        9
    );

    return unusedFirst(loved, before.likeIds).slice(0, LOOK_TRIES);
}

const LOOK_TRIES = 5;
/** How far down a look's list to read: past what earlier pours this evening took off the top. */
const LOOK_REACH = 48;

const unusedFirst = (ids: string[], used: ReadonlySet<string>): string[] => [
    ...ids.filter((id) => !used.has(id)),
    ...ids.filter((id) => used.has(id)),
];

/**
 * The look lens: the videos nearest a loved one by look (§5e), the loved one itself left out.
 *
 * Asked of the same search the library's "more like this" uses. A loved video that has not been
 * through the embed stage yet is passed over for the next, as is one whose look this evening has
 * used up; none at all, and the lens is empty and the others make up its share.
 */
const lookLens = async (
    auth: AuthContext,
    seed: number,
    before: Before
): Promise<{ likeId: string; ids: string[] } | null> => {
    for (const likeId of await runOffThread(lookSourcesReads(auth, seed, before))) {
        const query = videoQuery({ like: likeId, sort: "look", limit: LOOK_REACH });

        try {
            await prepareLook(query, auth);

            const { items } = await listMediaOffThread(query, auth);

            const ids = items.map((item) => item.id).filter((id) => !before.mediaIds.has(id));

            if (ids.length > 0) return { likeId, ids };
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
    before: Before,
    look: { likeId: string; ids: string[] } | null
): ReadPlan<Dealt[]> {
    // What is already out this evening is left out below, so each draw reaches past it.
    const out = before.mediaIds.size;
    // Five times the share, so what the other lenses fall short of can be made up from here.
    const never = yield* shuffled(
        auth,
        seed,
        { watched: "never" },
        POUR_MIX.neverOpened * 5 + out,
        1
    );
    const loved = yield* shuffled(
        auth,
        seed,
        { groups: [LOVED_GROUP], notSeenFor: LOVED_NOT_LATELY_DAYS },
        POUR_MIX.lovedNotLately + out,
        2
    );

    // One performer, the pour's: never opened of theirs first, then the rest of theirs.
    const random = generator(seed);
    const cold = yield* read(
        "lovedColdPerformers",
        auth.userId,
        auth.accessibleRootIds,
        LOVED_NOT_LATELY_DAYS
    );
    const unpoured = cold.filter((id) => !before.tagIds.has(id));
    const choice = unpoured.length > 0 ? unpoured : cold;
    const performer = choice.length > 0 ? choice[Math.floor(random() * choice.length)] : null;
    const performerIds =
        performer === null
            ? []
            : [
                  ...(yield* shuffled(
                      auth,
                      seed,
                      { tags: [performer], watched: "never" },
                      POUR_MIX.performer + out,
                      3
                  )),
                  ...(yield* shuffled(
                      auth,
                      seed,
                      { tags: [performer] },
                      POUR_MIX.performer * 2 + out,
                      4
                  )),
              ];

    const chance = yield* shuffled(auth, seed, {}, POUR_MIX.chance + POUR_SIZE + out, 8);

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
        random,
        before.mediaIds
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

const entriesOf = (row: pourRepo.PourRow): PourEntry[] => {
    const parsed = pourEntriesSchema.safeParse(JSON.parse(row.itemsJson));

    return parsed.success ? parsed.data : [];
};

/** The room's pours, newest first, each saying whether it is this evening's. */
const poursHere = (auth: AuthContext): { rows: pourRepo.PourRow[]; pours: PourStop[] } => {
    const rows = pourRepo.list(auth.userId, roomOf(auth));
    const zone = householdZone();
    const evening = eveningIn(zone);

    return {
        rows,
        pours: rows.map(({ id, pouredAt }) => ({
            id,
            pouredAt,
            tonight: eveningIn(zone, new Date(pouredAt)) === evening,
        })),
    };
};

/**
 * A pour in the request's room: the one named, or this evening's latest. With none this evening
 * there is nothing to show until somebody asks for one -- reading never deals it.
 */
export const getPour = async (auth: AuthContext, id?: string): Promise<PourResponse> => {
    const { rows, pours } = poursHere(auth);
    const at = pours.findIndex((pour) => (id === undefined ? pour.tonight : pour.id === id));

    if (at < 0) {
        if (id !== undefined) throw new NotFoundError("That pour is no longer kept");

        return { pour: null, pours };
    }

    const pour: Pour = {
        ...pours[at],
        items: await runOffThread(itemsReads(entriesOf(rows[at]), auth)),
    };

    return { pour, pours };
};

/** Deals a pour and keeps it, and answers with it. Nothing this evening has poured is in it. */
export const pourAnother = async (auth: AuthContext): Promise<PourResponse> => {
    const domain = roomOf(auth);
    const { rows, pours } = poursHere(auth);
    const before = dealtBefore(rows.filter((_, i) => pours[i].tonight).flatMap(entriesOf));
    const id = randomUUID();
    const seed = pourSeed(id);
    const dealt = await runOffThread(
        dealReads(auth, seed, before, await lookLens(auth, seed, before))
    );

    if (dealt.length === 0) {
        throw new ConflictError("There is nothing left here to pour this evening");
    }

    const seen = pourRepo.lastViewed(
        auth.userId,
        dealt.map((entry) => entry.mediaId)
    );

    pourRepo.save(
        id,
        auth.userId,
        domain,
        JSON.stringify(
            dealt.map((entry) => ({ ...entry, seenAt: seen.get(entry.mediaId) ?? null }))
        )
    );
    pourRepo.prune(auth.userId, domain, POUR_KEEP);

    return getPour(auth, id);
};
