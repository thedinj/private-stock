import { allowsPrivate } from "@private-stock/core";
import { tagRepo } from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import { inRoom, roomOf } from "./room";

/**
 * What a name typed into a tag box means (§6 "One keyword box"), for every service that takes
 * one: items, clips, bulk applies, and keywords on performers.
 *
 * Its own module, using the repo only, so that each asks the same question the same way: the
 * writer's own tag, else the library's, else a new one that is private where the facet allows.
 */

export interface TypedTag {
    id: string;
    /** The system it is in, and so the audience of any assignment of it: null for the library. */
    ownerId: string | null;
}

export interface TypedTags {
    tags: TypedTag[];
    /** Whether any name was new: what the OCR and mention matching has to be told. */
    coined: boolean;
}

/** The tags some names mean, coining those nobody has. Two spellings of one tag are one. */
export const tagsForNames = (kind: string, names: string[], auth: AuthContext): TypedTags => {
    const room = roomOf(auth);
    const tags = new Map<string, TypedTag>();
    let coined = false;

    for (const name of names) {
        coined ||= !tagRepo.resolveForViewer(room, kind, name, auth.userId);

        const tag = tagRepo.ensureForViewer(room, kind, name, auth.userId);

        tags.set(tag.id, tag);
    }

    return { tags: [...tags.values()], coined };
};

/**
 * What to take off for each thing named: the first of these that is there to come off.
 *
 * Resolved, never created: removing a name nobody has used is a no-op, not a coinage. An id is
 * one tag. A name may be two, the writer's own and the library's, and only what the item or clip
 * carries says which was meant. Somebody else's private tag is not there, as on every read.
 */
export const tagsNamed = (
    kind: string,
    { names, tagIds }: { names: string[]; tagIds?: string[] },
    auth: AuthContext
): TypedTag[][] => {
    const room = roomOf(auth);
    const byId = (tagIds ?? []).map((tagId) => {
        const tag = tagRepo.findById(tagId);

        return tag &&
            tag.kind === kind &&
            inRoom(tag, auth) &&
            (tag.ownerId === null || tag.ownerId === auth.userId)
            ? [{ id: tag.id, ownerId: tag.ownerId }]
            : [];
    });
    const byName = names.map((name) =>
        (allowsPrivate(kind) ? [auth.userId, null] : [null]).flatMap((ownerId) => {
            const resolved = tagRepo.resolveName(room, kind, name, ownerId);

            return resolved ? [{ id: resolved.tag.id, ownerId }] : [];
        })
    );

    return [...byId, ...byName];
};
