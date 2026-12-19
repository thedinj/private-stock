import { normalizeName } from "./domain.js";

/**
 * Tagging from a name, by itself (§5d "Tagging from a name, by itself").
 *
 * A performer whose name is in an item's own text -- its filename and folders, its title, the
 * file's own metadata -- is tagged on it without anybody pressing anything, when the name is one
 * that does not turn up by accident. Measured on the production library before it was built
 * (2026-11-30): of 2,551 items whose filename, title or metadata named a performer, 2,363 had been
 * tagged with them by hand and none refused. The doubt was all in short single names -- three of
 * them held every one of the 44 matches nobody had accepted.
 *
 * What a name has to be, by its shape (words split at separators *and* at camelCase, so
 * "ParkerLee", "parker_lee" and "Parker Lee" are one shape; letters counted without separators):
 *
 * - **strong**: two or more words of two or more letters, `NAME_FULL_LETTERS` letters in all --
 *   tags;
 * - **medium**: one word of `NAME_WORD_LETTERS` or more letters ("solazola"), or a short full
 *   name ("Jo Li") -- tags once the performer has *earned* it: `NAME_EARNED` of their named items
 *   tagged by a person, and none refused;
 * - **weak**: one short word ("Chris") -- never.
 *
 * Never on on-screen text alone (OCR has its own review) bar `screenNameTags`, never a name that
 * is also another tag's name in the room, never on an item refused for them.
 */

/** Letters a single-word name needs before it can tag at all. */
export const NAME_WORD_LETTERS = 6;

/** Letters a name of two or more words needs to tag without having earned it. */
export const NAME_FULL_LETTERS = 8;

/** Named items a person has tagged with a medium-tier performer before their name tags alone. */
export const NAME_EARNED = 3;

/** The fields whose mention counts. Not `screen`: what OCR read is checked in its own review. */
export const NAME_AUTO_TAG_FIELDS = ["filename", "title", "metadata"] as const;

export type NameTier = "strong" | "medium" | "weak";

const TIER_RANK: Record<NameTier, number> = { weak: 0, medium: 1, strong: 2 };

/**
 * A name's words, whatever separates them: spaces, `_`, `+`, `.`, `-`, or a change from
 * lower to upper case. A name stored all in lower case and glued ("parkerlee") cannot be split,
 * and counts as one word.
 */
const nameParts = (name: string): string[] =>
    normalizeName(name.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2"))
        .split(" ")
        .filter(Boolean);

export const nameTier = (name: string): NameTier => {
    const parts = nameParts(name);
    const letters = parts.reduce((sum, part) => sum + part.length, 0);

    if (parts.length >= 2) {
        return letters >= NAME_FULL_LETTERS && parts.every((part) => part.length >= 2)
            ? "strong"
            : "medium";
    }

    return letters >= NAME_WORD_LETTERS ? "medium" : "weak";
};

/** The strongest of a performer's names: their own and every alias. */
export const bestNameTier = (names: readonly string[]): NameTier =>
    names.reduce<NameTier>((best, name) => {
        const tier = nameTier(name);

        return TIER_RANK[tier] > TIER_RANK[best] ? tier : best;
    }, "weak");

export interface NameAutoTagFacts {
    /** The performer's name and aliases. */
    names: readonly string[];
    /** Their items named in a counted field and tagged with them by a person. */
    earned: number;
    /** Whether any item naming them was refused for them. */
    refused: boolean;
    /** Whether one of their names is also another tag's name or alias in the room. */
    clash: boolean;
}

/** Whether this performer's name tags by itself, and the tier that decided it. */
export const nameAutoTags = (facts: NameAutoTagFacts): { tier: NameTier; tags: boolean } => {
    const tier = bestNameTier(facts.names);

    if (facts.clash || tier === "weak") return { tier, tags: false };
    if (tier === "strong") return { tier, tags: true };

    return { tier, tags: facts.earned >= NAME_EARNED && !facts.refused };
};

/** Every field a name can be found in, on-screen text included: what a screen name's trust counts. */
export const NAME_SCREEN_TRUST_FIELDS = ["filename", "title", "metadata", "screen"] as const;

/**
 * Whether on-screen text tags the performer or source it names without being asked (§5d "A full
 * name on screen", "A one-word name on screen"): what was read is the name, alone or inside other
 * text, and it is a full name or a one-word name of 6 letters or more.
 *
 * A performer's one-word name also needs nobody to have refused them and no other tag's name in
 * the room to share it. It no longer needs them to have **earned** it, as the filename rule does
 * (2026-12-13): 91 such pairs had been accepted by hand in the four days the rule held them back,
 * and none of any kind ever rejected. A source has no refusals and no facts: the pair query
 * already leaves out a string another tag in the room was read from. A misreading or a short name
 * is asked about -- unless the source is **trusted** (§5d "A trusted source", 2026-12-19): an
 * administrator said its name on screen is right however it is read, so every pair for it tags,
 * misreadings and short names included. 223 misreadings of two watermarks were waiting when it
 * was decided, and no source pair of any kind had ever been rejected.
 */
export const screenNameTags = (
    pair: { kind: string; matchedText: string; tagKind: string; trusted?: boolean },
    performer: Pick<NameAutoTagFacts, "refused" | "clash"> | undefined
): boolean => {
    if (pair.tagKind === "source" && pair.trusted) {
        return pair.kind === "exact" || pair.kind === "contains" || pair.kind === "near";
    }

    if (pair.kind !== "exact" && pair.kind !== "contains") return false;

    const tier = nameTier(pair.matchedText);

    if (tier === "strong") return true;
    if (tier !== "medium") return false;
    if (pair.tagKind === "source") return true;

    return performer !== undefined && !performer.refused && !performer.clash;
};

/** One performer as the rule reads them, with who they are. */
export interface NameAutoTagPerformer extends NameAutoTagFacts {
    tagId: string;
    name: string;
}

/**
 * The (item, performer) pairs the rule tags, by performer: every candidate pair whose performer's
 * name passes. Shared by the worker that tags and the preview beside the switch, so what is shown
 * is what would be done.
 */
export const pickNameAutoTags = (
    pairs: readonly { mediaId: string; tagId: string }[],
    performers: readonly NameAutoTagPerformer[]
): Map<string, { name: string; mediaIds: string[] }> => {
    const passing = new Map(
        performers.filter((performer) => nameAutoTags(performer).tags).map((p) => [p.tagId, p.name])
    );
    const picked = new Map<string, { name: string; mediaIds: string[] }>();

    for (const { mediaId, tagId } of pairs) {
        const name = passing.get(tagId);

        if (name === undefined) continue;

        const entry = picked.get(tagId) ?? { name, mediaIds: [] };

        entry.mediaIds.push(mediaId);
        picked.set(tagId, entry);
    }

    return picked;
};
