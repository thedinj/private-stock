import {
    NotFoundError,
    ValidationError,
    isDescribedKind,
    type CarriedKeywordsResponse,
    type ChangeTagKeywordsInput,
    type ChangeTagKeywordsResult,
    type DescribedKind,
    type KeywordsInUseResponse,
} from "@private-stock/core";
import { db, tagKeywordRepo, tagRepo } from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import { vocabularyChanged } from "./ocrMatchHooks";
import { roomOf } from "./room";
import { visibleTo, writesTo } from "./tagService";

/**
 * Keywords on performers and sources (§6 "Keywords on performers and sources").
 *
 * The rules are an item's: anybody signed in may put a public keyword on a performer or take one
 * off, and a private one is its owner's alone. Neither changes the performer's name or what it is
 * on, so neither needs a curator. The items are untouched -- they are found by these through the
 * library's filter, never tagged -- so nothing is reindexed.
 */

/** Refuses a tag the viewer cannot see, or one that cannot carry keywords. */
const assertDescribed = (tagIds: string[], auth: AuthContext): void => {
    for (const tagId of tagIds) {
        const tag = tagRepo.findById(tagId);

        if (!tag || !visibleTo(tag, auth)) {
            throw new NotFoundError("Tag not found");
        }

        if (!isDescribedKind(tag.kind)) {
            throw new ValidationError("Only performers and sources can carry keywords");
        }
    }
};

export const changeTagKeywords = (
    input: ChangeTagKeywordsInput,
    auth: AuthContext
): ChangeTagKeywordsResult => {
    const tagIds = [...new Set(input.tagIds)];
    const owner = writesTo(input.scope, auth);

    return db.transaction((): ChangeTagKeywordsResult => {
        assertDescribed(tagIds, auth);

        let changed = 0;
        let coined = false;

        for (const name of input.names) {
            const known = tagRepo.resolveName(roomOf(auth), "tag", name, owner);

            if (input.mode === "remove") {
                // Resolved, never created: taking off a name nobody has used does nothing.
                if (!known) continue;

                changed += tagKeywordRepo.remove(tagIds, known.tag.id);
                // The last use taken off retires it, as on an item (§14 "Taking off the last use").
                tagRepo.pruneUnused([known.tag.id]);
                continue;
            }

            coined ||= !known;
            changed += tagKeywordRepo.add(
                tagIds,
                tagRepo.ensureTag(roomOf(auth), "tag", name, owner, auth.userId),
                auth.userId
            );
        }

        if (coined) vocabularyChanged("tag", owner);

        return { changed };
    })();
};

/** The keywords any of these performers or sources carry, for the box that edits a selection. */
export const listCarriedKeywords = (
    tagIds: string[],
    auth: AuthContext
): CarriedKeywordsResponse => {
    assertDescribed(tagIds, auth);

    return {
        keywords: tagKeywordRepo.carriedBy([...new Set(tagIds)], auth.userId).map((row) => ({
            ...row,
            private: row.private === 1,
        })),
    };
};

/** The keywords on any performer, or any source, in this room: what the filters offer. */
export const listKeywordsInUse = (
    kind: DescribedKind,
    auth: AuthContext
): KeywordsInUseResponse => {
    const rows = tagKeywordRepo.inUse(roomOf(auth), kind, auth.userId);
    const aliases = tagRepo.aliasesByTag(rows.map((row) => row.tagId));

    return {
        keywords: rows.map((row) => ({
            ...row,
            private: row.private === 1,
            aliases: aliases.get(row.tagId) ?? [],
        })),
    };
};
