import { normalizeName } from "./domain.js";
import { similarity } from "./ocr.js";

/**
 * Whether two performers' names are one name dressed differently (§5f "Names alike").
 *
 * A handle is a name with trimmings: `thereallucyxx`, `lucy_vip`, `luucy22`. The trimmings here are
 * the ones that told known pairs apart on the production library (2026-12-25), where a performer's
 * aliases are pairs already known to be one person. Descriptive words -- little, miss, baby, girl
 * -- are left out on purpose: taking them off found no known pair the rest had not, and three that
 * were new. They are part of the name.
 */

const BEFORE = /^(\d+|the|its|iam|im|real|not|x+(ox*)*)/;
const AFTER = /(\d+|x+(ox*)*|vip|tv|official|real)$/;

/** Fewer letters than this is not a name to compare: what is left would match by accident. */
const CORE_MIN = 4;

/** Names this alike once their trimmings are off may be one person's. */
export const NAMES_ALIKE_LINE = 0.8;

const squash = (name: string): string => normalizeName(name).replace(/ /g, "");

/**
 * A name without its trimmings and with repeated letters once: `The Real Luucy_xx22` → `lucy`. Null
 * where too little is left to compare. For comparing only: `anna` comes back as `ana`.
 */
export const nameCore = (name: string): string | null => {
    let core = squash(name);

    for (let before = ""; before !== core;) {
        before = core;

        for (const trimming of [BEFORE, AFTER]) {
            const rest = core.replace(trimming, "");

            if (rest.length >= CORE_MIN) core = rest;
        }
    }

    core = core.replace(/(.)\1+/gu, "$1");

    return core.length >= CORE_MIN ? core : null;
};

/** Text and how many of each letter it has, by which most pairs are ruled out unread. */
interface Lettered {
    text: string;
    letters: Uint8Array;
}

/** A name made ready to compare with many. */
export interface ComparableName {
    name: string;
    squashed: Lettered;
    core: Lettered | null;
}

/** Letters share a place where their codes agree this far: a bound, so a clash only loosens it. */
const LETTER_PLACES = 32;

const lettered = (text: string): Lettered => {
    const letters = new Uint8Array(LETTER_PLACES);

    for (let i = 0; i < text.length; i += 1) letters[text.charCodeAt(i) % LETTER_PLACES] += 1;

    return { text, letters };
};

export const comparableName = (name: string): ComparableName => {
    const core = nameCore(name);

    return { name, squashed: lettered(squash(name)), core: core === null ? null : lettered(core) };
};

/**
 * How alike two texts are, or 0 where they cannot reach the line. A slip changes the length by one
 * at most and mends one letter either has over the other, so either count over the slips allowed
 * rules a pair out. Reading every pair took 3.7 s on the NAS for 1,544 names (2026-12-25).
 */
const alikeText = (a: Lettered, b: Lettered): number => {
    const longest = Math.max(a.text.length, b.text.length);
    const slips = longest * (1 - NAMES_ALIKE_LINE) + 1e-9;

    if (longest === 0 || Math.abs(a.text.length - b.text.length) > slips) return 0;

    let over = 0;
    let under = 0;

    for (let i = 0; i < LETTER_PLACES; i += 1) {
        const more = a.letters[i] - b.letters[i];

        if (more > 0) over += more;
        else under -= more;
    }

    return Math.max(over, under) > slips ? 0 : similarity(a.text, b.text);
};

/** How alike two names are, 0 to 1: as written, or without their trimmings where that is closer. */
export const nameLikeness = (a: ComparableName, b: ComparableName): number =>
    a.core === null || b.core === null
        ? 0
        : Math.max(alikeText(a.core, b.core), alikeText(a.squashed, b.squashed));

/** The two most alike of two performers' names, aliases included; null under the line. */
export const closestNames = (
    ours: readonly ComparableName[],
    theirs: readonly ComparableName[]
): { ours: string; theirs: string; likeness: number } | null => {
    let best: { ours: string; theirs: string; likeness: number } | null = null;

    for (const a of ours) {
        for (const b of theirs) {
            const likeness = nameLikeness(a, b);

            if (likeness >= NAMES_ALIKE_LINE && likeness > (best?.likeness ?? 0)) {
                best = { ours: a.name, theirs: b.name, likeness };
            }
        }
    }

    return best;
};
