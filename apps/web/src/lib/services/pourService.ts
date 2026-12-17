import { randomUUID } from "node:crypto";

import {
    domainSkipsStage,
    effectiveTimeZone,
    LOVED_GROUP,
    LOVED_NOT_LATELY_DAYS,
    NEW_PERSON_MIN_ITEMS,
    POUR_KEEP,
    POUR_LENSES,
    POUR_MORNING_HOUR,
    POUR_POOL,
    POUR_SHARE,
    POUR_SIZE,
    POUR_THEME_MIN,
    POUR_THEMED_CHANCE,
    ConflictError,
    NotFoundError,
    pourEntriesSchema,
    pourThemeSchema,
    SETTING_KEYS,
    throttleSettingsSchema,
    type MediaQuery,
    type Pour,
    type PourEntry,
    type PourItem,
    type PourReason,
    type PourResponse,
    type PourStop,
    type PourTheme,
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
 *
 * A pour is five lenses drawn from a pool (`POUR_POOL`), or -- about one in five -- one idea for the
 * whole evening (§14j "A theme").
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

type Bucket = {
    reason: PourReason;
    ids: string[];
    /** The tag each id was poured for, where they differ. */
    tagIds?: string[];
    tagId?: string;
    pairTagId?: string;
    likeId?: string;
    newPersonId?: string;
};
type Dealt = Omit<PourEntry, "seenAt">;

/**
 * What this evening's pours have already dealt, for the next to differ from: their videos are
 * left out, and the look's source, the tags and the stranger are others where there are others.
 */
type Before = {
    mediaIds: Set<string>;
    likeIds: Set<string>;
    tagIds: Set<string>;
    newPersonIds: Set<string>;
};

export const dealtBefore = (entries: PourEntry[]): Before => ({
    mediaIds: new Set(entries.map((entry) => entry.mediaId)),
    likeIds: new Set(entries.flatMap((entry) => entry.likeId ?? [])),
    tagIds: new Set(entries.flatMap((entry) => [entry.tagId ?? [], entry.pairTagId ?? []].flat())),
    newPersonIds: new Set(entries.flatMap((entry) => entry.newPersonId ?? [])),
});

const dealtOf = (bucket: Bucket, id: string, i: number): Dealt => {
    const tagId = bucket.tagIds?.[i] || bucket.tagId;

    return {
        mediaId: id,
        reason: bucket.reason,
        ...(tagId ? { tagId } : {}),
        ...(bucket.pairTagId ? { pairTagId: bucket.pairTagId } : {}),
        ...(bucket.likeId ? { likeId: bucket.likeId } : {}),
        ...(bucket.newPersonId ? { newPersonId: bucket.newPersonId } : {}),
    };
};

/**
 * Chooses the pour from what each lens offers: each up to its share (`POUR_SHARE`), an item once
 * -- under the first lens that offered it, so the look's run stays whole -- and the shortfall made
 * up from the spares in order, each under its own reason, so an item drawn at random is never said
 * to be unopened. A spare whose lens was not drawn makes a section of its own. Nothing in
 * `without` is poured.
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
    const sections: { reason: PourReason; entries: Dealt[] }[] = [];

    for (const bucket of buckets) {
        const entries: Dealt[] = [];

        bucket.ids.forEach((id, i) => {
            if (entries.length >= POUR_SHARE || taken.has(id)) return;

            taken.add(id);
            entries.push(dealtOf(bucket, id, i));
        });
        sections.push({ reason: bucket.reason, entries });
    }

    let count = sections.reduce((sum, section) => sum + section.entries.length, 0);

    for (const { reason, ids } of spare) {
        let into = sections.find((section) => section.reason === reason);

        for (const id of ids) {
            if (count >= POUR_SIZE) break;
            if (taken.has(id)) continue;

            if (!into) {
                into = { reason, entries: [] };
                sections.push(into);
            }

            taken.add(id);
            into.entries.push({ mediaId: id, reason });
            count += 1;
        }
    }

    return sections
        .filter((section) => section.entries.length > 0)
        .map((section) => ({ section, at: random() }))
        .sort((a, b) => a.at - b.at)
        .flatMap(({ section }) => section.entries);
};

/** A seeded shuffle, so a pour draws the same way from the same seed. */
export const shuffle = <T>(items: readonly T[], random: () => number): T[] => {
    const out = [...items];

    for (let i = out.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }

    return out;
};

/** One of `choices`, the ones this evening has not poured by first. */
const pick = <T>(
    choices: readonly T[],
    used: (choice: T) => boolean,
    random: () => number
): T | null => {
    const fresh = choices.filter((choice) => !used(choice));
    const from = fresh.length > 0 ? fresh : choices;

    return from.length > 0 ? from[Math.floor(random() * from.length)] : null;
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

/** What a lens is given: who is asking, the pour's draw, and what the evening has poured. */
type Deal = {
    auth: AuthContext;
    seed: number;
    random: () => number;
    before: Before;
    /** How long each step took, in milliseconds, for the line a deal logs. */
    took: Array<[string, number]>;
};

/** Runs one step of a deal and notes how long it took. */
const timed = async <T>(deal: Deal, step: string, run: () => Promise<T>): Promise<T> => {
    const started = performance.now();

    try {
        return await run();
    } finally {
        deal.took.push([step, Math.round(performance.now() - started)]);
    }
};

/** Days that count as lately, for Lately loved and Newly named. */
const LATELY_DAYS = 14;
/** Not seen for a year, for Second chance. */
const SECOND_CHANCE_DAYS = 365;
/** How many recently named videos Newly named draws from. */
const NEWLY_NAMED_REACH = 200;

const LOOK_TRIES = 5;
/** How far down a look's list to read: past what earlier pours this evening took off the top. */
const LOOK_REACH = 48;
/** A drift (§14j): three hops, two videos at each, each hop from the last video taken. */
const DRIFT_HOPS = 3;
const DRIFT_STEP = 2;
/** The drift that is a whole evening: as many hops as it takes, for as long as this allows. */
const THEME_DRIFT_HOPS = 15;
const THEME_DRIFT_BUDGET_MS = 10_000;

const unusedFirst = (ids: string[], used: ReadonlySet<string>): string[] => [
    ...ids.filter((id) => !used.has(id)),
    ...ids.filter((id) => used.has(id)),
];

/**
 * A few loved videos, in the pour's order: the look and the drift try them until one has been
 * looked at. The ones this evening has already set out from come last.
 */
function* lookSourcesReads(deal: Deal, salt: number): ReadPlan<string[]> {
    const loved = yield* shuffled(
        deal.auth,
        deal.seed,
        { groups: [LOVED_GROUP] },
        LOOK_TRIES + deal.before.likeIds.size,
        salt
    );

    return unusedFirst(loved, deal.before.likeIds).slice(0, LOOK_TRIES);
}

/**
 * The videos nearest one by look (§5e), by the same search the library's "more like this" uses,
 * or null when it has not been through the embed stage yet. Anything else -- the look index
 * unreadable, the model not there -- is thrown, and costs the lens.
 */
const nearestByLook = async (auth: AuthContext, likeId: string): Promise<string[] | null> => {
    const query = videoQuery({ like: likeId, sort: "look", limit: LOOK_REACH });

    try {
        await prepareLook(query, auth);

        return (await listMediaOffThread(query, auth)).items.map((item) => item.id);
    } catch (error) {
        if (error instanceof ConflictError || error instanceof NotFoundError) return null;

        throw error;
    }
};

/**
 * The look lens: the videos nearest a loved one by look, the loved one itself left out. A loved
 * video that has not been through the embed stage yet is passed over for the next, as is one
 * whose look this evening has used up.
 */
const lookLens = async (deal: Deal): Promise<Bucket | null> => {
    for (const likeId of await runOffThread(lookSourcesReads(deal, 9))) {
        const ids = (await nearestByLook(deal.auth, likeId))?.filter(
            (id) => !deal.before.mediaIds.has(id)
        );

        if (ids && ids.length > 0) {
            deal.before.likeIds.add(likeId);

            return { reason: "look", ids, likeId };
        }
    }

    return null;
};

/**
 * A drift from `start`: the nearest by look to it, then the nearest to the last of those, and so
 * on -- it starts at something loved and ends somewhere else. Stops where a hop finds nothing new,
 * or where the time runs out.
 */
const driftFrom = async (
    auth: AuthContext,
    start: string,
    avoid: ReadonlySet<string>,
    hops: number,
    deadline: number
): Promise<string[]> => {
    const seen = new Set<string>([start, ...avoid]);
    const taken: string[] = [];
    let from = start;

    for (let hop = 0; hop < hops && Date.now() < deadline; hop += 1) {
        const near = await nearestByLook(auth, from);
        const next = (near ?? []).filter((id) => !seen.has(id)).slice(0, DRIFT_STEP);

        if (next.length === 0) break;

        next.forEach((id) => seen.add(id));
        taken.push(...next);
        from = next[next.length - 1];
    }

    return taken;
};

const drift = async (deal: Deal, hops: number, budgetMs: number): Promise<Bucket | null> => {
    const deadline = Date.now() + budgetMs;

    for (const likeId of await runOffThread(lookSourcesReads(deal, 10))) {
        if (Date.now() >= deadline) break;

        const ids = await driftFrom(deal.auth, likeId, deal.before.mediaIds, hops, deadline);

        if (ids.length > 0) {
            deal.before.likeIds.add(likeId);

            return { reason: "drift", ids, likeId };
        }
    }

    return null;
};

/** A tag's videos, never opened first, then the rest of theirs. */
function* tagVideosReads(
    deal: Deal,
    tagId: string,
    salt: number,
    rest: Partial<MediaQuery> = {}
): ReadPlan<string[]> {
    const out = deal.before.mediaIds.size;

    return [
        ...(yield* shuffled(
            deal.auth,
            deal.seed,
            { tags: [tagId], watched: "never" },
            POUR_SHARE + out,
            salt
        )),
        ...(yield* shuffled(
            deal.auth,
            deal.seed,
            { tags: [tagId], ...rest },
            POUR_SHARE * 2 + out,
            salt + 1
        )),
    ];
}

/** One loved tag of a kind that nobody has visited in two months: a performer, source or tag. */
function* coldTagReads(
    deal: Deal,
    reason: "performer" | "source" | "tag",
    salt: number
): ReadPlan<Bucket | null> {
    const cold = yield* read(
        "lovedColdTags",
        deal.auth.userId,
        deal.auth.accessibleRootIds,
        LOVED_NOT_LATELY_DAYS,
        reason
    );
    const tagId = pick(cold, (id) => deal.before.tagIds.has(id), deal.random);

    if (tagId === null) return null;

    deal.before.tagIds.add(tagId);

    return { reason, ids: yield* tagVideosReads(deal, tagId, salt), tagId };
}

/** A performer loved in the last fortnight: theirs not seen lately, never opened first. */
function* latelyLovedReads(deal: Deal): ReadPlan<Bucket | null> {
    const lately = yield* read(
        "latelyLovedPerformers",
        deal.auth.userId,
        deal.auth.accessibleRootIds,
        LATELY_DAYS
    );
    const tagId = pick(lately, (id) => deal.before.tagIds.has(id), deal.random);

    if (tagId === null) return null;

    deal.before.tagIds.add(tagId);

    return {
        reason: "latelyLoved",
        ids: yield* tagVideosReads(deal, tagId, 11, { notSeenFor: LATELY_DAYS }),
        tagId,
    };
}

/** The pairing a lens or a theme pours: a loved performer and a co-star barely seen. */
function* pairingReads(deal: Deal, count: number): ReadPlan<Bucket | null> {
    const pairs = yield* read("pairings", deal.auth.userId, deal.auth.accessibleRootIds);
    const pair = pick(pairs, (p) => deal.before.tagIds.has(p.coStarId), deal.random);

    if (pair === null) return null;

    deal.before.tagIds.add(pair.lovedId).add(pair.coStarId);

    const out = deal.before.mediaIds.size;
    const both = yield* shuffled(
        deal.auth,
        deal.seed,
        { tags: [pair.lovedId, pair.coStarId] },
        count + out,
        12
    );
    const coStar = yield* shuffled(
        deal.auth,
        deal.seed,
        { tags: [pair.coStarId] },
        count + out,
        13
    );
    const loved = yield* shuffled(deal.auth, deal.seed, { tags: [pair.lovedId] }, count + out, 14);

    return {
        reason: "pairing",
        ids: [...new Set([...both, ...coStar, ...loved])],
        tagId: pair.lovedId,
        pairTagId: pair.coStarId,
    };
}

/** One stranger seen in at least `minItems` videos, and those videos. */
function* strangerReads(deal: Deal, minItems: number): ReadPlan<Bucket | null> {
    const found = yield* read("strangers", deal.auth.userId, deal.auth.accessibleRootIds, minItems);
    const stranger = pick(found, (s) => deal.before.newPersonIds.has(s.newPersonId), deal.random);

    if (stranger === null) return null;

    deal.before.newPersonIds.add(stranger.newPersonId);

    return {
        reason: "stranger",
        ids: shuffle(stranger.mediaIds, deal.random),
        newPersonId: stranger.newPersonId,
    };
}

/** Never opened and at random: lenses of their own, and what the others' shortfall comes from. */
type Spares = { never: string[]; chance: string[] };

function* sparesReads(deal: Deal): ReadPlan<Spares> {
    // What is already out this evening is left out below, so each draw reaches past it.
    const out = deal.before.mediaIds.size;

    return {
        // Five times the share, so what the other lenses fall short of can be made up from here.
        never: yield* shuffled(deal.auth, deal.seed, { watched: "never" }, POUR_SHARE * 5 + out, 1),
        chance: yield* shuffled(deal.auth, deal.seed, {}, POUR_SHARE + POUR_SIZE + out, 8),
    };
}

/** The stage a lens depends on, where it has one: a room that skips it never draws the lens. */
const LENS_NEEDS: Partial<Record<PourReason, string>> = {
    look: "embed",
    drift: "embed",
    stranger: "faces",
};

/** One lens of the pool, dealt. Null when it has nothing to offer here. */
const lens = async (reason: PourReason, deal: Deal, spares: Spares): Promise<Bucket | null> => {
    const out = deal.before.mediaIds.size;

    switch (reason) {
        case "look":
            return lookLens(deal);
        case "drift":
            return drift(deal, DRIFT_HOPS, THEME_DRIFT_BUDGET_MS);
        case "performer":
            return runOffThread(coldTagReads(deal, "performer", 3));
        case "source":
            return runOffThread(coldTagReads(deal, "source", 15));
        case "tag":
            return runOffThread(coldTagReads(deal, "tag", 17));
        case "pairing":
            return runOffThread(pairingReads(deal, POUR_SHARE));
        case "latelyLoved":
            return runOffThread(latelyLovedReads(deal));
        case "stranger":
            return runOffThread(strangerReads(deal, NEW_PERSON_MIN_ITEMS));
        case "neverOpened":
            return { reason, ids: spares.never };
        case "chance":
            return { reason, ids: spares.chance };
        case "lovedNotLately":
            return {
                reason,
                ids: await runOffThread(
                    shuffled(
                        deal.auth,
                        deal.seed,
                        { groups: [LOVED_GROUP], notSeenFor: LOVED_NOT_LATELY_DAYS },
                        POUR_SHARE + out,
                        2
                    )
                ),
            };
        case "secondChance":
            return {
                reason,
                ids: await runOffThread(
                    shuffled(
                        deal.auth,
                        deal.seed,
                        { minRating: 2, maxRating: 3, notSeenFor: SECOND_CHANCE_DAYS },
                        POUR_SHARE + out,
                        5
                    )
                ),
            };
        case "newlyNamed":
            return {
                reason,
                ids: shuffle(
                    await runOffThread(
                        read(
                            "newlyNamedIds",
                            deal.auth.userId,
                            deal.auth.accessibleRootIds,
                            LATELY_DAYS,
                            NEWLY_NAMED_REACH
                        )
                    ),
                    deal.random
                ),
            };
        case "started":
            return null;
    }
};

const runsHere = (deal: Deal, need: string | undefined): boolean =>
    need === undefined || !domainSkipsStage(roomOf(deal.auth), need);

/**
 * The mix: the pool in the pour's own order, each lens dealt until five have something to pour
 * that this evening has not. A lens that fails costs the lens, never the evening.
 */
const dealMixed = async (deal: Deal): Promise<Dealt[]> => {
    const spares = await timed(deal, "spares", () => runOffThread(sparesReads(deal)));
    const buckets: Bucket[] = [];

    for (const reason of shuffle(POUR_POOL, deal.random)) {
        if (buckets.length >= POUR_LENSES) break;
        if (!runsHere(deal, LENS_NEEDS[reason])) continue;

        try {
            const bucket = await timed(deal, reason, () => lens(reason, deal, spares));

            if (bucket?.ids.some((id) => !deal.before.mediaIds.has(id))) buckets.push(bucket);
        } catch (error) {
            console.warn(`[pour] the ${reason} lens failed, poured without it: ${String(error)}`);
        }
    }

    return compose(
        buckets,
        [
            { reason: "neverOpened", ids: spares.never },
            { reason: "chance", ids: spares.chance },
        ],
        deal.random,
        deal.before.mediaIds
    );
};

/** A theme's one section: in its own order, nothing the evening has poured, thirty at most. */
const themed = (bucket: Bucket | null, without: ReadonlySet<string>): Dealt[] | null => {
    if (bucket === null) return null;

    const entries = bucket.ids
        .filter((id) => !without.has(id))
        .slice(0, POUR_SIZE)
        .map((id, i) => dealtOf(bucket, id, i));

    return entries.length >= POUR_THEME_MIN ? entries : null;
};

/** One performer loved, from their first video to their last. */
function* verticalReads(deal: Deal): ReadPlan<Bucket | null> {
    const loved = yield* read(
        "lovedPerformers",
        deal.auth.userId,
        deal.auth.accessibleRootIds,
        POUR_THEME_MIN
    );
    const tagId = pick(loved, (id) => deal.before.tagIds.has(id), deal.random);

    if (tagId === null) return null;

    const { ids } = yield* read(
        "listMediaIdsPage",
        videoQuery({
            tags: [tagId],
            sort: "capturedAt",
            direction: "asc",
            limit: Math.min(200, POUR_SIZE + deal.before.mediaIds.size),
        }),
        deal.auth.userId,
        deal.auth.accessibleRootIds
    );

    return { reason: "performer", ids, tagId };
}

const THEME_NEEDS: Partial<Record<PourTheme, string>> = { drift: "embed", stranger: "faces" };

const theme = async (name: PourTheme, deal: Deal): Promise<Bucket | null> => {
    switch (name) {
        case "vertical":
            return runOffThread(verticalReads(deal));
        case "drift":
            return drift(deal, THEME_DRIFT_HOPS, THEME_DRIFT_BUDGET_MS);
        case "pairing":
            return runOffThread(pairingReads(deal, POUR_SIZE));
        case "stranger":
            return runOffThread(strangerReads(deal, POUR_THEME_MIN));
    }
};

/**
 * One idea for the evening (§14j "A theme"): the themes in the pour's order, the first that makes
 * an evening -- `POUR_THEME_MIN` at least -- taken. None does, and the pour is mixed.
 */
const dealTheme = async (deal: Deal): Promise<{ theme: PourTheme; dealt: Dealt[] } | null> => {
    for (const name of shuffle(pourThemeSchema.options, deal.random)) {
        if (!runsHere(deal, THEME_NEEDS[name])) continue;

        try {
            const dealt = themed(
                await timed(deal, `theme ${name}`, () => theme(name, deal)),
                deal.before.mediaIds
            );

            if (dealt) return { theme: name, dealt };
        } catch (error) {
            console.warn(`[pour] the ${name} theme failed: ${String(error)}`);
        }
    }

    return null;
};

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

    for (const tagId of new Set(entries.flatMap((entry) => [entry.tagId, entry.pairTagId]))) {
        const tag = tagId ? tagRepo.findById(tagId) : null;

        if (tagId && tag) names.set(tagId, tag.name);
    }

    return entries.map((entry) => ({
        item: tiles.get(entry.mediaId) ?? null,
        mediaId: entry.mediaId,
        reason: entry.reason,
        tagId: entry.tagId ?? null,
        tagName: entry.tagId ? (names.get(entry.tagId) ?? null) : null,
        pairTagName: entry.pairTagId ? (names.get(entry.pairTagId) ?? null) : null,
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
 * The deals running now, by viewer and room, each to the id of the pour it will keep.
 *
 * A deal takes long enough on the NAS that somebody leaves and comes back to a card that still
 * says there is no pour, asks again, and gets two (2026-12-16 and 17). So a second ask while one
 * is dealing waits for it, and a read says one is coming (`pouring`). In memory: one web process
 * deals, and a restart forgets nothing worth keeping -- the deal it cut short kept nothing.
 */
const dealing = new Map<string, Promise<string>>();

const dealKey = (auth: AuthContext): string => `${auth.userId}:${roomOf(auth)}`;

/**
 * `run` for `key`, or the one already running for it: never two at once. The key is free again
 * once it settles, either way.
 */
export const singleFlight = <T>(
    flights: Map<string, Promise<T>>,
    key: string,
    run: () => Promise<T>
): Promise<T> => {
    const running = flights.get(key);

    if (running) return running;

    const flight = run().finally(() => flights.delete(key));

    flights.set(key, flight);

    return flight;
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

        return { pour: null, pours, pouring: dealing.has(dealKey(auth)) };
    }

    const theme = pourThemeSchema.safeParse(rows[at].theme);
    const pour: Pour = {
        ...pours[at],
        theme: theme.success ? theme.data : null,
        items: await runOffThread(itemsReads(entriesOf(rows[at]), auth)),
    };

    return { pour, pours, pouring: dealing.has(dealKey(auth)) };
};

/**
 * Deals a pour and keeps it, and answers with it. Nothing this evening has poured is in it. About
 * one in five is on one idea; the rest are five lenses from the pool.
 *
 * One at a time for a viewer in a room: asked again while one is dealing, it answers with that
 * one (`dealing`). And `first` -- "Pour an evening", asked from a card that has none -- answers
 * with this evening's when there is one already, poured while the card was not looking.
 */
export const pourAnother = async (
    auth: AuthContext,
    options: { first?: boolean } = {}
): Promise<PourResponse> => {
    const key = dealKey(auth);
    const running = dealing.get(key);

    if (running) {
        await running;

        return getPour(auth);
    }

    if (options.first && poursHere(auth).pours.some((pour) => pour.tonight)) {
        return getPour(auth);
    }

    return getPour(auth, await singleFlight(dealing, key, () => dealOne(auth)));
};

/** Deals one pour and keeps it: its id. */
const dealOne = async (auth: AuthContext): Promise<string> => {
    const started = performance.now();
    const domain = roomOf(auth);
    const { rows, pours } = poursHere(auth);
    const id = randomUUID();
    const seed = pourSeed(id);
    const deal: Deal = {
        auth,
        seed,
        random: generator(seed),
        before: dealtBefore(rows.filter((_, i) => pours[i].tonight).flatMap(entriesOf)),
        took: [],
    };
    const onIdea = deal.random() < POUR_THEMED_CHANCE ? await dealTheme(deal) : null;
    const dealt = onIdea?.dealt ?? (await dealMixed(deal));

    // What a deal costs, step by step, to find what makes it slow on the NAS (2026-12-17).
    console.info(
        `[pour] dealt ${onIdea ? `on ${onIdea.theme}` : "the mix"} in ${Math.round(performance.now() - started)} ms: ${deal.took.map(([step, ms]) => `${step} ${ms}`).join(", ")}`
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
        ),
        onIdea?.theme ?? null
    );
    pourRepo.prune(auth.userId, domain, POUR_KEEP);

    return id;
};

/** Forgets one of the viewer's pours in this room, and answers with the room as it is then. */
export const deletePour = async (auth: AuthContext, id: string): Promise<PourResponse> => {
    if (!pourRepo.remove(id, auth.userId, roomOf(auth))) {
        throw new NotFoundError("That pour is no longer kept");
    }

    return getPour(auth);
};
