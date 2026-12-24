import { foldForComparison } from "./ocr.js";
import { matchedAlias, matchTagNames, type TagMatcher } from "./ocrTagMatch.js";

/**
 * New names (§5d "New names"): people and studios proposed from what is read on screen, before
 * the vocabulary knows them.
 *
 * The one kind of evidence so far is a handle: `onlyfans.com/lunacorvid`, read on more than one
 * item. A proposal is keyed by the name it proposes, squashed, and never by what found it, so a
 * decision about `lunacorvid` -- later, not a name, added -- holds whichever detector proposes it
 * next. Everything here is pure: the web reads the findings, this groups them.
 */

/** One reading of text on one item. */
export interface HandleFinding {
    mediaId: string;
    /** As read, case and all: the case is what splits `LunaCorvid`. */
    text: string;
    textNorm: string;
}

/** A handle read in some text: where it was, and the handle itself as written. */
export interface ReadHandle {
    domain: string;
    handle: string;
}

/**
 * Path segments that are a site's furniture rather than somebody's handle:
 * `manyvids.com/Profile/123/lunacorvid` names lunacorvid, not "profile".
 */
const FURNITURE = new Set([
    "c",
    "channel",
    "channels",
    "clips",
    "model",
    "models",
    "p",
    "pornstar",
    "pornstars",
    "profile",
    "star",
    "stars",
    "store",
    "u",
    "user",
    "users",
    "video",
    "videos",
]);

const DOMAIN_PATH = /([a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.[a-z]{2,6})\/(\S+)/i;

/** The squashed form a proposal is keyed by: lower case, letters and digits only. */
export const handleKey = (handle: string): string => handle.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Fewest letters and digits a handle needs to be proposed. Below five the readings were words and
 * scraps -- `the`, `its`, `mom`, `que`, `pip` -- and the first 245 decisions skipped every one
 * (2026-12-17).
 */
export const PROPOSAL_MIN_LENGTH = 5;

/**
 * The handle in a reading shaped `<domain>/<handle>`, or null.
 *
 * The first path segment that is not a site's furniture and not a number, up to the first space:
 * a reading that runs on past the handle ("onlyfans.com/lunacorvid new video") names lunacorvid. A
 * handle needs `PROPOSAL_MIN_LENGTH` characters, three of them letters, so `x.com/ab1`, `x.com/the`
 * and a bare query string are not names.
 */
export const handleOf = (text: string): ReadHandle | null => {
    const found = DOMAIN_PATH.exec(text);

    if (!found) {
        return null;
    }

    for (const segment of found[2].split("/")) {
        const handle = segment
            .replace(/^@+/, "")
            .replace(/[?#].*$/, "")
            .replace(/^[._-]+|[._-]+$/g, "");

        if (handle === "" || /^\d+$/.test(handle) || FURNITURE.has(handle.toLowerCase())) {
            continue;
        }

        if (!/^[A-Za-z0-9._-]+$/.test(handle)) {
            return null;
        }

        const key = handleKey(handle);

        return key.length >= PROPOSAL_MIN_LENGTH &&
            key.length <= 40 &&
            (key.match(/[a-z]/g)?.length ?? 0) >= 3
            ? { domain: found[1].toLowerCase(), handle }
            : null;
    }

    return null;
};

/**
 * The words a handle is dressed in that are nobody's name: `vip`, `xxx`, `xo`, `official`, and a
 * leading `the`, `its` or `real`. "Zoeywgr Vip" was offered as a name, and taken (2026-12-17).
 */
const HANDLE_DRESSING = new Set(["vip", "xxx", "xo", "xoxo", "official", "the", "its", "real"]);

/**
 * A handle written as a person's name, or null when it gives no way to say where the words are:
 * `luna_corvid`, `luna.corvid` and `LunaCorvid` are Luna Corvid, `lunacorvid` could be anything.
 *
 * Digits are dropped, since a handle's `x` or `99` is not part of anybody's name -- and a digit
 * inside a word does not split it: `honeybunn3y` and `k8lyn096` are styled single words, not
 * "Honeybunn Y" and "K Lyn". A single letter left over is not a word (`SexLineV8` is not "Sex Line
 * V"), and neither is the dressing (`HANDLE_DRESSING`).
 */
export const splitHandle = (handle: string): string | null => {
    const words = handle
        .replace(/([A-Za-z])\d+(?=[A-Za-z])/g, "$1")
        .replace(/\d+/g, " ")
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .split(/[\s._-]+/)
        .filter((word) => word.length > 1 && !HANDLE_DRESSING.has(word.toLowerCase()));

    if (words.length < 2) {
        return null;
    }

    return words.map((word) => word[0].toUpperCase() + word.slice(1).toLowerCase()).join(" ");
};

/**
 * A handle that cannot be split, without its dressing: `emilyrvip` is emilyr, `therealkaterina69`
 * katerina69. Null when there is none to take off, or too little would be left.
 */
export const undressHandle = (handle: string): string | null => {
    const lower = handle.toLowerCase();
    const bare = lower
        .replace(/^(?:the|its|real)+/, "")
        .replace(/(?:[._-]?(?:vip|xxx|xoxo|xo|official))+$/, "");

    return bare !== lower && handleKey(bare).length >= PROPOSAL_MIN_LENGTH ? bare : null;
};

/** What is known about a handle already, from the vocabulary of the room. */
export type HandleKnown =
    /** A name or alias says it outright: matching already offers it in To tag. */
    | { known: true }
    /** Nobody, but it may be a misreading of these: a letter away, or one of them cut short. */
    | { known: false; near: NearName[] };

/**
 * A name a handle may be a misreading of: one letter away (`rickikiti`, Rickikitti), or the name
 * cut short by the frame's edge or a line's end (`piperqui`, Piper Quinn).
 */
export interface NearName {
    tagId: string;
    name: string;
    kind: string;
    how: "letter" | "cut";
}

/**
 * What the room's vocabulary knows of a handle: a name or alias that says it, or the names it may
 * be a misreading of -- one letter away, or cut short.
 *
 * Matched as read, and squashed too, since a handle's separators are not a name's: `yui_woo` is
 * Yuiwoo and `suck-a-saurus` is Suckasaurus, though matching the reading word by word sees two
 * and three words. And a handle that folds onto a name -- equal once the glyphs recognition
 * confuses are discounted -- is that name, whichever of the two was misread: the tag `ellalowe1`
 * was coined from `ellalowel` read wrong, and proposing the handle again as somebody new is
 * proposing her twice.
 *
 * A handle that is the start of a name is that name cut short: of the first 112 skipped, 49 were
 * (`piperqui`, `shesmytra`, `victo`, and bare first names -- `piper`, `rachel` -- that begin one).
 * Matching cannot see that, since the reading holds less than the name, so the names are scanned.
 */
export const handleKnown = (
    handle: string,
    matcher: TagMatcher,
    inRoom: (tagId: string) => boolean,
    tagOf: (tagId: string) => { name: string; kind: string }
): HandleKnown => {
    const squashed = handleKey(handle);
    const folded = foldForComparison(squashed).replace(/ /g, "");

    if ((matcher.folded.get(folded) ?? []).some(inRoom)) {
        return { known: true };
    }

    const matches = [handle, squashed]
        .flatMap((text) => matchTagNames(text, matcher))
        .filter((match) => inRoom(match.tagId));

    if (matches.some((match) => match.kind !== "near")) {
        return { known: true };
    }

    const near = new Map<string, NearName["how"]>();

    for (const match of matches) {
        near.set(match.tagId, "letter");
    }

    if (folded.length >= PROPOSAL_MIN_LENGTH) {
        for (const [name, tagIds] of matcher.folded) {
            if (name.length > folded.length && name.startsWith(folded)) {
                for (const tagId of tagIds.filter(inRoom)) {
                    near.set(tagId, near.get(tagId) ?? "cut");
                }
            }
        }
    }

    return {
        known: false,
        near: [...near].map(([tagId, how]) => ({ tagId, ...tagOf(tagId), how })),
    };
};

/**
 * The alias a handle is near to, or null when it is the tag's own name: "one letter from Pyra
 * Fae" makes no sense of `lyrafae` when the name one letter away is an alias.
 */
export const nearAlias = (
    handle: string,
    near: Pick<NearName, "name" | "how">,
    aliases: readonly string[]
): string | null => {
    const key = handleKey(handle);

    if (near.how === "letter") {
        return matchedAlias([handle, key], near.name, aliases);
    }

    const fold = (text: string): string => foldForComparison(text).replace(/ /g, "");
    const begins = (name: string): boolean => fold(name).startsWith(fold(key));

    return begins(near.name) ? null : (aliases.find(begins) ?? null);
};

export interface ProposalTag {
    tagId: string;
    name: string;
    kind: string;
    /** Known only by a label (§6 "Mystery performers"). */
    unnamed?: boolean;
}

/** One name proposed from handles, with what was read and where. */
export interface HandleProposal {
    key: string;
    /** The spelling read on the most items. */
    handle: string;
    itemCount: number;
    /** Sites it was read under, most items first. */
    domains: string[];
    /** Every spelling of the key (`luna_corvid`, `luna.corvid`), most items first. */
    variants: Array<{ text: string; itemCount: number }>;
    /**
     * Readings that fold onto the handle -- `lunac0rvid` -- and are taken for misreadings of it.
     * Each is corrected to the handle when the proposal is added, unless turned off.
     */
    misreadings: Array<{ text: string; itemCount: number }>;
    mediaIds: string[];
    /** Every reading's string, the handle's and its misreadings', for tagging what shows them. */
    textNorms: string[];
    misreadTextNorms: Record<string, string[]>;
    /** Performers and sources already on its items, most items first. */
    coTags: Array<ProposalTag & { itemCount: number }>;
    /** A name or alias says it already: matching offers it in To tag, so it is not waiting. */
    known: boolean;
    near: NearName[];
}

/** A handle key with the glyphs recognition confuses discounted: what groups its misreadings. */
const foldOf = (key: string): string => foldForComparison(key).replace(/ /g, "");

interface Reading {
    finding: HandleFinding;
    read: ReadHandle;
    key: string;
    /** Taken for a longer handle cut short: never the one a proposal is named by. */
    cut: boolean;
}

/**
 * The readings of handles, grouped the way proposals are.
 *
 * Keys that fold onto the same letters (`0` for `o`, `rn` for `m`) are one group. And a group
 * whose fold is the start of exactly one longer handle's -- or of a chain of them, each the start
 * of the next -- and is read on no more items than it is that handle cut short, by the frame's
 * edge or a line's end: `thefleshmechan` and `thefleshmechani` are thefleshmechanic, which was
 * coined twice when they were apart (2026-12-17). The start of two different handles could be
 * either, and stays its own; so does one read more often than the longer, which is more likely
 * the handle with something after it (`lunacorvid`, `lunacorvidx`).
 */
const groupReadings = (findings: HandleFinding[]): Reading[][] => {
    const byFold = new Map<string, Reading[]>();

    for (const finding of findings) {
        const read = handleOf(finding.text);

        if (!read) {
            continue;
        }

        const key = handleKey(read.handle);
        const fold = foldOf(key);
        const reading = { finding, read, key, cut: false };
        const group = byFold.get(fold);

        if (group) {
            group.push(reading);
        } else {
            byFold.set(fold, [reading]);
        }
    }

    const folds = [...byFold.keys()];

    for (const fold of folds) {
        if (fold.length < PROPOSAL_MIN_LENGTH) {
            continue;
        }

        const longer = folds.filter(
            (other) => other.length > fold.length && other.startsWith(fold)
        );

        if (longer.length === 0) {
            continue;
        }

        const longest = longer.reduce((a, b) => (b.length > a.length ? b : a));

        if (!longer.every((other) => longest.startsWith(other))) {
            continue;
        }

        const cut = byFold.get(fold)!;
        const itemsOf = (readings: Reading[]): number =>
            new Set(readings.map((reading) => reading.finding.mediaId)).size;

        if (itemsOf(cut) > itemsOf(byFold.get(longest)!)) {
            continue;
        }

        for (const reading of cut) {
            reading.cut = true;
        }

        byFold.get(longest)!.push(...cut);
        byFold.delete(fold);
    }

    return [...byFold.values()];
};

/**
 * The items a handle is read on, its misreadings' included: exactly the items of its proposal
 * (`groupHandles`), grouped the same way. The Library's `handle` filter, so "See the items" on
 * New names shows the items the row counts and no others.
 */
export const itemsReadingHandle = (findings: HandleFinding[], handle: string): string[] => {
    const fold = foldOf(handleKey(handle));

    if (fold === "") {
        return [];
    }

    const group = groupReadings(findings).find((readings) =>
        readings.some((reading) => foldOf(reading.key) === fold)
    );

    return [...new Set((group ?? []).map((reading) => reading.finding.mediaId))];
};

/** Items a handle has to be read on before it is proposed: one is a typo as often as a name. */
export const PROPOSAL_MIN_ITEMS = 2;

const countBy = <T>(values: T[]): Array<[T, number]> => {
    const counts = new Map<T, number>();

    for (const value of values) {
        counts.set(value, (counts.get(value) ?? 0) + 1);
    }

    return [...counts].sort((a, b) => b[1] - a[1]);
};

/**
 * Handles grouped into proposals, most items first.
 *
 * Grouped as `groupReadings` does: keys that fold onto the same letters, and handles cut short,
 * are one proposal. The key read on the most items, not cut, is the handle; the rest are its
 * misreadings. Nothing else merges -- `lyrafae` and `pyrafae` are one letter apart and two people.
 * One read on fewer than `PROPOSAL_MIN_ITEMS` items is left out.
 *
 * One the vocabulary already knows is kept and marked: it is not waiting, but a decision about it
 * -- one added, most often, which is how it came to be known -- still has to be shown. So is one
 * that may be a misreading of a name (`near`) when every item it is read on carries that name
 * already: there is nothing left to decide. Most of the first evening's adds were those, made
 * aliases -- `rickikiti` of Rickikitti, `gemmaele` of gemmaelle -- that tagged nothing (2026-12-17).
 */
export const groupHandles = (
    findings: HandleFinding[],
    known: (handle: string) => HandleKnown,
    tagsOn: (mediaId: string) => ProposalTag[]
): HandleProposal[] => {
    const proposals: HandleProposal[] = [];

    for (const readings of groupReadings(findings)) {
        const itemsOf = (rows: Reading[]): number =>
            new Set(rows.map((row) => row.finding.mediaId)).size;
        const byKey = new Map<string, Reading[]>();

        for (const reading of readings) {
            byKey.set(reading.key, [...(byKey.get(reading.key) ?? []), reading]);
        }

        const keys = [...byKey].sort(
            (a, b) => Number(a[1][0].cut) - Number(b[1][0].cut) || itemsOf(b[1]) - itemsOf(a[1])
        );
        const [key, own] = keys[0];
        const handle = countBy(own.map((row) => row.read.handle))[0][0];
        const mediaIds = [...new Set(readings.map((row) => row.finding.mediaId))];

        if (itemsOf(own) < PROPOSAL_MIN_ITEMS) {
            continue;
        }

        const verdict = known(handle);
        const variants = countBy(own.map((row) => row.read.handle)).map(([text]) => ({
            text,
            itemCount: itemsOf(own.filter((row) => row.read.handle === text)),
        }));
        const misreadTextNorms: Record<string, string[]> = {};
        const misreadings = keys.slice(1).map(([, rows]) => {
            const text = countBy(rows.map((row) => row.read.handle))[0][0];

            misreadTextNorms[text] = [...new Set(rows.map((row) => row.finding.textNorm))];

            return { text, itemCount: itemsOf(rows) };
        });
        const coTags = countBy(
            mediaIds.flatMap((mediaId) =>
                tagsOn(mediaId).map((tag) =>
                    JSON.stringify([tag.tagId, tag.name, tag.kind, tag.unnamed === true])
                )
            )
        ).map(([json, itemCount]) => {
            const [tagId, name, kind, unnamed] = JSON.parse(json) as [
                string,
                string,
                string,
                boolean,
            ];

            return { tagId, name, kind, itemCount, ...(unnamed ? { unnamed } : {}) };
        });
        const carried = coTags[0]?.itemCount === mediaIds.length ? coTags[0] : undefined;
        const misreadOfCarried =
            !verdict.known &&
            carried !== undefined &&
            verdict.near.some((name) => name.tagId === carried.tagId);

        proposals.push({
            key,
            handle,
            itemCount: mediaIds.length,
            domains: countBy(readings.map((row) => row.read.domain)).map(([domain]) => domain),
            variants,
            misreadings,
            mediaIds,
            textNorms: [...new Set(own.map((row) => row.finding.textNorm))],
            misreadTextNorms,
            coTags,
            known: verdict.known || misreadOfCarried,
            near: verdict.known ? [] : verdict.near,
        });
    }

    return proposals.sort((a, b) => b.itemCount - a.itemCount || a.key.localeCompare(b.key));
};

/**
 * The names a proposal offers, the primary first.
 *
 * A name split from the handle comes first when there is one -- it is what a person's name looks
 * like -- then every spelling read, then, for a handle that does not split, the handle without its
 * dressing (`emilyrvip`, emilyr). When most of its items already carry one performer, that
 * performer is where it goes and its name is primary (§5d "New names": "the items already say
 * who").
 */
export const proposalNames = (proposal: Pick<HandleProposal, "handle" | "variants">): string[] => {
    const split = splitHandle(proposal.handle);
    const read = proposal.variants.map((variant) => variant.text);
    const bare = split ? null : undressHandle(proposal.handle);

    return [...(split ? [split] : []), ...read, ...(bare ? [bare] : [])];
};

/** Share of a proposal's items one tag must be on to be offered as where it goes. */
export const PROPOSAL_CO_TAG_SHARE = 0.5;

/** The tag a proposal's items already say it is, if one is on at least half of them. */
export const likelyTag = (
    proposal: Pick<HandleProposal, "coTags" | "itemCount">
): (ProposalTag & { itemCount: number }) | null => {
    const top = proposal.coTags[0];

    return top &&
        top.itemCount >= PROPOSAL_MIN_ITEMS &&
        top.itemCount / proposal.itemCount >= PROPOSAL_CO_TAG_SHARE
        ? top
        : null;
};

/**
 * Whether adding a proposal would tag nothing: every item it is read on carries the performer or
 * source it would go to already. Adding it then gives that tag an alias and no items, which is
 * worth something only for items not read yet, so it waits apart from the ones that tag. A mystery
 * performer's never does: the handle is the name they are missing.
 */
export const alreadyTagged = (proposal: Pick<HandleProposal, "coTags" | "itemCount">): boolean => {
    const likely = likelyTag(proposal);

    return likely?.itemCount === proposal.itemCount && !likely.unnamed;
};

/** The reading with the misread handle replaced by the handle, for correcting it on accept. */
export const correctHandle = (text: string, misread: string, handle: string): string => {
    const at = text.indexOf(misread);

    return at < 0 ? text : text.slice(0, at) + handle + text.slice(at + misread.length);
};
