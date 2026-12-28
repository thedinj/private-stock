import { z } from "zod";

import type { tagKinds } from "./domain.js";

/** The facets the app offers (§5b), the ones a domain relabels. */
type OfferedTagKind = (typeof tagKinds)[number];

/**
 * Domains: what kind of collection a library holds (ARCHITECTURE.md §21).
 *
 * Every library belongs to exactly one, and the app is always *in* one. Being in a domain
 * narrows every read to that domain's libraries, so the family videos and the cellar never
 * share a grid, a search or a suggestion.
 *
 * The list is code, not a table. Each domain carries a look and a vocabulary, and a row would
 * need a theme editor to mean anything. Like `tagKinds`, there is no CHECK on the column, so
 * adding a domain is an edit and not a migration.
 *
 * The keys say what the content is. The labels are the house it lives in, and the labels can
 * change without touching a row.
 */
export const domainKinds = ["family", "cellar", "games"] as const;
export const domainKindSchema = z.enum(domainKinds);
export type DomainKind = z.infer<typeof domainKindSchema>;

/**
 * Where a browser with no memory of a domain starts.
 *
 * The family room, not the cellar. A browser that has forgotten where it was is the browser
 * most likely to be in front of somebody else, so it opens on the domain that is safe to show.
 */
export const DEFAULT_DOMAIN: DomainKind = "family";

/** The library every root created before domains existed belongs to. */
export const LEGACY_DOMAIN: DomainKind = "cellar";

/** The request header the browser's API client sends with every call. */
export const DOMAIN_HEADER = "x-ps-domain";

/** The query parameter for requests that cannot set a header (`EventSource`). */
export const DOMAIN_PARAM = "domain";

export interface FacetLabel {
    /** Singular, as a box is titled: "Performer", "Person", "Game". */
    one: string;
    /** Plural, as a list is titled. */
    many: string;
}

export interface DomainProfile {
    kind: DomainKind;
    label: string;
    /**
     * Whether the account's PIN keeps this room (§21 "Getting into the cellar", §12c). One flag
     * for all of it: entering asks for the PIN on the wine rack, the screen lock comes down here
     * after a while away and from the header's key, and the PIN opens only this room. There is
     * no separate "lockable" -- a lock where the PIN guards nothing, or a guard that never locks
     * again, would be two meanings of one PIN.
     */
    guarded: boolean;
    /**
     * What the room switcher's hidden line says, for a guarded room (§21 "Getting into the
     * cellar"): the line is not listed until the menu is held, and this is all it says. Null
     * for a room that is listed like any other.
     */
    entrance: string | null;
    /**
     * What the room holds, in two words, under its name on the switcher's plan of the house
     * (§21 "Going from room to room"). Null for a guarded room: its line is only ever read by
     * someone already inside it, who does not need telling.
     */
    kept: string | null;
    /** What each facet is called here. The stored kind never changes. */
    facets: Record<OfferedTagKind, FacetLabel>;
    /**
     * Pipeline stages that do not apply to this room's items (§21 "Stages a room does not
     * use"), recorded `skipped` without being run. A fact about the content, not a setting: a
     * face detector has nothing to find in a game's frames, OCR reads a HUD as noise, and the
     * CPU either would spend is the NAS's whole budget. Subtracted from the Processing page's
     * switches, never added to them.
     */
    skipsStages: readonly string[];
    /**
     * Where the part worth seeing sits in an item (§21 "Where a room looks first"). Null is the
     * whole of it. A number is "the last this-many milliseconds": a game recording is saved
     * after the moment it was saved for, so the moment is at its end -- the tasting plays it, the
     * hover preview is cut from it, and in review mode the viewer opens there (review mode is in
     * every room; elsewhere it opens at the start). Watching opens at
     * the start, so a run of whole recordings can still be queued.
     */
    tailMs: number | null;
    /**
     * Whether review mode opens a little before the first face rather than at the start (§21
     * "Where a room looks first"). A Cellar video opens on title cards and a studio's intro, and
     * a pass there is about who is in it; the first legible face is where that begins. Only
     * where there is no tail -- the tail already says where to look.
     */
    reviewOpensAtFace: boolean;
}

/**
 * Each domain's vocabulary.
 *
 * **Relabelled, never renamed.** Internally a person in an item is a `performer` everywhere,
 * because that is what three hundred files and every stored row call it. A domain changes what
 * the box *says*, so the family room files people and the game room files players and games,
 * without a migration or a second code path.
 */
export const domainProfiles: Record<DomainKind, DomainProfile> = {
    family: {
        kind: "family",
        label: "Parlour",
        guarded: false,
        entrance: null,
        kept: "Family videos",
        facets: {
            performer: { one: "Person", many: "People" },
            source: { one: "Source", many: "Sources" },
            tag: { one: "Keyword", many: "Keywords" },
        },
        // Look is for watching by look, which is the Cellar's idea; there is little text burned
        // into a family video to read.
        skipsStages: ["embed", "pose", "ocr", "ocrDesktop"],
        tailMs: null,
        reviewOpensAtFace: false,
    },
    cellar: {
        kind: "cellar",
        label: "Cellar",
        guarded: true,
        entrance: "The stair",
        kept: null,
        facets: {
            performer: { one: "Performer", many: "Performers" },
            source: { one: "Source", many: "Sources" },
            tag: { one: "Keyword", many: "Keywords" },
        },
        skipsStages: [],
        tailMs: null,
        reviewOpensAtFace: true,
    },
    games: {
        kind: "games",
        label: "Game Room",
        guarded: false,
        entrance: null,
        kept: "Game highlights",
        facets: {
            performer: { one: "Player", many: "Players" },
            source: { one: "Game", many: "Games" },
            tag: { one: "Keyword", many: "Keywords" },
        },
        // Players are filed by hand and from filenames. OCR would read the HUD -- ammo counts and
        // killfeeds -- into the search index and the review queue. The look-alike fingerprints
        // (`phash`, `tileprint`) matched clips of one map under one HUD far more often than
        // copies of one clip; identical copies are still found from the identity hash.
        skipsStages: ["faces", "embed", "pose", "ocr", "ocrDesktop", "phash", "tileprint"],
        // Saved after the fact, so the moment is in the last seconds (§14d "Reviewing
        // recordings for a reel").
        tailMs: 10_000,
        reviewOpensAtFace: false,
    },
};

/**
 * The room a tab opens in, given the rooms an administrator has left on (§21 "Turning a room
 * off").
 *
 * The room it asked for when that one is on. Otherwise the default room, then the first room on
 * that is not guarded, and a guarded room only when nothing else is on -- a fallback is a door
 * the browser did not choose, so it opens onto the room that is safe to show whenever there is
 * one. Landing in a guarded room still goes through its gate: the move is a `switchDomain`,
 * which forgets that this tab ever passed one. With nothing on at all (which the server refuses
 * to store) the default room is the answer, as it is for a browser with no memory.
 */
export const roomToOpen = (wanted: DomainKind, enabled: readonly DomainKind[]): DomainKind => {
    if (enabled.includes(wanted)) {
        return wanted;
    }

    const on = domainKinds.filter((kind) => enabled.includes(kind));
    const open = on.filter((kind) => !domainProfiles[kind].guarded);

    if (open.includes(DEFAULT_DOMAIN)) {
        return DEFAULT_DOMAIN;
    }

    return open[0] ?? on[0] ?? DEFAULT_DOMAIN;
};

/** A stored or sent value, read leniently: anything unknown is not a domain. */
export const parseDomain = (raw: string | null | undefined): DomainKind | null => {
    const parsed = domainKindSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
};

/**
 * Whether an item in this room skips a stage. A domain the code does not know (a row written by
 * a newer build, read by an older one) skips nothing: running a stage is the safe mistake.
 */
export const domainSkipsStage = (domain: string | null | undefined, stage: string): boolean => {
    const known = parseDomain(domain);

    return known !== null && domainProfiles[known].skipsStages.includes(stage);
};

/** The room's tail, or null when it looks at the whole item. Unknown rooms look at the whole. */
export const domainTailMs = (domain: string | null | undefined): number | null => {
    const known = parseDomain(domain);

    return known === null ? null : domainProfiles[known].tailMs;
};

/** How long before the first face a review opens, so the cut into the scene is seen (§21). */
export const REVIEW_FACE_LEAD_MS = 2_000;

/**
 * A first face later than this share of the item is not trusted as the end of the intro (§21):
 * on the Cellar's 8,320 videos the median first legible face was 9% in, and one this late more
 * often means the detector missed the earlier ones than that a quarter of the item is intro.
 */
export const REVIEW_FACE_CAP = 0.25;

/** Where a review opens without a face to go by: past most intros, before most of anything. */
export const REVIEW_FALLBACK_SHARE = 0.1;

/** Shorter than this, an item has no intro worth skipping and opens at the start. */
export const REVIEW_SKIP_MIN_MS = 30_000;

/**
 * Where an item opens in review mode in this room (§21 "Where a room looks first"), or null for
 * "the beginning, as usual". Null too while the length is not known.
 *
 * - A room with a tail opens at the start of it, never below zero for an item shorter than the
 *   tail -- that one is all tail.
 * - A room that opens at faces opens `REVIEW_FACE_LEAD_MS` before the first legible face
 *   (`firstFaceMs`, null when the faces stage has not run or found none), unless that face is
 *   past `REVIEW_FACE_CAP`; then, or without one, `REVIEW_FALLBACK_SHARE` of the way in. A face
 *   at the very start opens at the start: the item has no intro.
 * - Every other room opens at the start.
 */
export const reviewStartMs = (
    domain: string | null | undefined,
    durationMs: number | null | undefined,
    firstFaceMs: number | null = null
): number | null => {
    const known = parseDomain(domain);

    if (known === null || durationMs == null || !Number.isFinite(durationMs) || durationMs <= 0) {
        return null;
    }

    const profile = domainProfiles[known];

    if (profile.tailMs !== null) {
        return Math.max(0, Math.round(durationMs - profile.tailMs));
    }

    if (!profile.reviewOpensAtFace || durationMs < REVIEW_SKIP_MIN_MS) {
        return null;
    }

    if (firstFaceMs !== null && firstFaceMs <= durationMs * REVIEW_FACE_CAP) {
        const target = firstFaceMs - REVIEW_FACE_LEAD_MS;

        return target > 0 ? Math.round(target) : null;
    }

    return Math.round(durationMs * REVIEW_FALLBACK_SHARE);
};
