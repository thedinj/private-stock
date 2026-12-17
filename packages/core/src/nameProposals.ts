import { foldForComparison } from "./ocr.js";
import { matchTagNames, type TagMatcher } from "./ocrTagMatch.js";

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
 * The handle in a reading shaped `<domain>/<handle>`, or null.
 *
 * The first path segment that is not a site's furniture and not a number, up to the first space:
 * a reading that runs on past the handle ("onlyfans.com/lunacorvid new video") names lunacorvid. A
 * handle needs three letters, so `x.com/ab1` and a bare query string are not names.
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

        return key.length <= 40 && (key.match(/[a-z]/g)?.length ?? 0) >= 3
            ? { domain: found[1].toLowerCase(), handle }
            : null;
    }

    return null;
};

/**
 * A handle written as a person's name, or null when it gives no way to say where the words are:
 * `luna_corvid`, `luna.corvid` and `LunaCorvid` are Luna Corvid, `lunacorvid` could be anything.
 * Digits are dropped, since a handle's `x` or `99` is not part of anybody's name.
 */
export const splitHandle = (handle: string): string | null => {
    const words = handle
        .replace(/\d+/g, " ")
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .split(/[\s._-]+/)
        .filter((word) => word.length > 0);

    if (words.length < 2) {
        return null;
    }

    return words.map((word) => word[0].toUpperCase() + word.slice(1).toLowerCase()).join(" ");
};

/** What is known about a handle already, from the vocabulary of the room. */
export type HandleKnown =
    /** A name or alias says it outright: matching already offers it in To tag. */
    | { known: true }
    /** Nobody, but these names are one misread letter away. */
    | { known: false; near: Array<{ tagId: string; name: string }> };

/**
 * What the room's vocabulary knows of a handle: a name or alias that says it, or the names one
 * misread letter away.
 *
 * Matched as read, and squashed too, since a handle's separators are not a name's: `yui_woo` is
 * Yuiwoo and `suck-a-saurus` is Suckasaurus, though matching the reading word by word sees two
 * and three words. And a handle that folds onto a name -- equal once the glyphs recognition
 * confuses are discounted -- is that name, whichever of the two was misread: the tag `ellalowe1`
 * was coined from `ellalowel` read wrong, and proposing the handle again as somebody new is
 * proposing her twice.
 */
export const handleKnown = (
    handle: string,
    matcher: TagMatcher,
    inRoom: (tagId: string) => boolean,
    nameOf: (tagId: string) => string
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

    return {
        known: false,
        near: [...new Set(matches.map((match) => match.tagId))].map((tagId) => ({
            tagId,
            name: nameOf(tagId),
        })),
    };
};

export interface ProposalTag {
    tagId: string;
    name: string;
    kind: string;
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
    near: Array<{ tagId: string; name: string }>;
}

/** A handle key with the glyphs recognition confuses discounted: what groups its misreadings. */
const foldOf = (key: string): string => foldForComparison(key).replace(/ /g, "");

/**
 * The items a handle is read on, its misreadings' included: exactly the items of its proposal
 * (`groupHandles`), which groups by the same fold. The Library's `handle` filter, so "See the
 * items" on New names shows the items the row counts and no others.
 */
export const itemsReadingHandle = (findings: HandleFinding[], handle: string): string[] => {
    const fold = foldOf(handleKey(handle));

    if (fold === "") {
        return [];
    }

    return [
        ...new Set(
            findings
                .filter((finding) => {
                    const read = handleOf(finding.text);

                    return read !== null && foldOf(handleKey(read.handle)) === fold;
                })
                .map((finding) => finding.mediaId)
        ),
    ];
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
 * Grouped by key, and keys that fold onto the same letters (`0` for `o`, `rn` for `m`) are one
 * proposal: the key read on the most items is the handle, the rest its misreadings. Folding is
 * the only merging done -- `lyrafae` and `pyrafae` are one letter apart and two people. One read
 * on fewer than `PROPOSAL_MIN_ITEMS` items is left out. One the vocabulary already knows is kept
 * and marked: it is not waiting, but a decision about it -- one added, most often, which is how
 * it came to be known -- still has to be shown.
 */
export const groupHandles = (
    findings: HandleFinding[],
    known: (handle: string) => HandleKnown,
    tagsOn: (mediaId: string) => ProposalTag[]
): HandleProposal[] => {
    interface Reading {
        finding: HandleFinding;
        read: ReadHandle;
        key: string;
    }

    const byFold = new Map<string, Reading[]>();

    for (const finding of findings) {
        const read = handleOf(finding.text);

        if (!read) {
            continue;
        }

        const key = handleKey(read.handle);
        const fold = foldOf(key);
        const group = byFold.get(fold);

        if (group) {
            group.push({ finding, read, key });
        } else {
            byFold.set(fold, [{ finding, read, key }]);
        }
    }

    const proposals: HandleProposal[] = [];

    for (const readings of byFold.values()) {
        const itemsOf = (rows: Reading[]): number =>
            new Set(rows.map((row) => row.finding.mediaId)).size;
        const byKey = new Map<string, Reading[]>();

        for (const reading of readings) {
            byKey.set(reading.key, [...(byKey.get(reading.key) ?? []), reading]);
        }

        const keys = [...byKey].sort((a, b) => itemsOf(b[1]) - itemsOf(a[1]));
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
                tagsOn(mediaId).map((tag) => JSON.stringify([tag.tagId, tag.name, tag.kind]))
            )
        ).map(([json, itemCount]) => {
            const [tagId, name, kind] = JSON.parse(json) as [string, string, string];

            return { tagId, name, kind, itemCount };
        });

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
            known: verdict.known,
            near: verdict.known ? [] : verdict.near,
        });
    }

    return proposals.sort((a, b) => b.itemCount - a.itemCount || a.key.localeCompare(b.key));
};

/**
 * The names a proposal offers, the primary first.
 *
 * A name split from the handle comes first when there is one -- it is what a person's name looks
 * like -- then every spelling read. When most of its items already carry one performer, that
 * performer is where it goes and its name is primary (§5d "New names": "the items already say
 * who").
 */
export const proposalNames = (proposal: Pick<HandleProposal, "handle" | "variants">): string[] => {
    const split = splitHandle(proposal.handle);
    const read = proposal.variants.map((variant) => variant.text);

    return split ? [split, ...read] : read;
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
 * worth something only for items not read yet, so it waits apart from the ones that tag.
 */
export const alreadyTagged = (proposal: Pick<HandleProposal, "coTags" | "itemCount">): boolean =>
    likelyTag(proposal)?.itemCount === proposal.itemCount;

/** The reading with the misread handle replaced by the handle, for correcting it on accept. */
export const correctHandle = (text: string, misread: string, handle: string): string => {
    const at = text.indexOf(misread);

    return at < 0 ? text : text.slice(0, at) + handle + text.slice(at + misread.length);
};
