import {
    AuthorizationError,
    NotFoundError,
    type MentionRefusal,
    type UntaggedCount,
} from "@private-stock/core";
import { faceDecisionRepo, jobRepo, mentionRepo, tagRepo } from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import { lookupMedia } from "./mediaService";
import { inRoom } from "./room";

/**
 * "Not them", said from "Find untagged" (§5d): items whose own text names a tag, but somebody
 * else. They stop being offered for it — in the grid's filter, and on a performer's "Likely".
 *
 * Whoever may file things under the tag may say this: an administrator for the library's tags,
 * the owner for a private one. Only items this viewer can see.
 */
export const refuseMentions = (
    tagId: string,
    input: MentionRefusal,
    auth: AuthContext
): { refused: number } => {
    const tag = tagRepo.findById(tagId);

    if (!tag || (tag.ownerId !== null && tag.ownerId !== auth.userId) || !inRoom(tag, auth)) {
        throw new NotFoundError("Tag not found");
    }

    if (tag.ownerId === null && !auth.scopes.includes("admin")) {
        throw new AuthorizationError("Only an administrator can decide the library's names");
    }

    const visible = lookupMedia(input.mediaIds, auth).items.map((item) => item.id);

    // One decision, listed in History and undoable there (§5f "Decisions you can take back").
    return {
        refused: faceDecisionRepo.record(
            {
                actor: "user",
                userId: auth.userId,
                verdict: "isNot",
                tagId: tag.id,
                surface: "findUntagged",
            },
            () => mentionRepo.refuse(tag.id, visible, auth.userId)
        ).result,
    };
};

/**
 * Whether what names this tag may still be moving (§5d "Still matching").
 *
 * A name is matched against the library by the worker's `mentionMatch` run, a few seconds after
 * it is coined, so Find untagged opened straight after naming somebody -- the common way in --
 * would otherwise show an empty grid that reads as "nothing to tag". The run is library-wide, so
 * the answer is too: any run waiting or under way. Asked of a tag the viewer can see; somebody
 * else's private tag is not found, as everywhere else.
 */
export const mentionsMatching = (tagId: string, auth: AuthContext): { matching: boolean } => {
    const tag = tagRepo.findById(tagId);

    if (!tag || (tag.ownerId !== null && tag.ownerId !== auth.userId) || !inRoom(tag, auth)) {
        throw new NotFoundError("Tag not found");
    }

    return { matching: jobRepo.isLive("mentionMatch") };
};

/**
 * The same answer with how many items name the tag and do not carry it, for a page that says so
 * before handing over to the grid (§5d "Find untagged"). Apart, so the grid's polling never counts.
 */
export const untaggedCount = (tagId: string, auth: AuthContext): UntaggedCount => ({
    ...mentionsMatching(tagId, auth),
    untagged: mentionRepo.countUntagged(tagId, auth.accessibleRootIds),
});
