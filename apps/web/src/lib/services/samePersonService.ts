import {
    AuthorizationError,
    NotFoundError,
    type SamePersonBringBackInput,
    type SamePersonDecideInput,
    type SamePersonList,
    type SamePersonPage,
    type SamePersonPair,
    type SamePersonQuery,
    type SamePersonWaiting,
} from "@private-stock/core";
import { samePersonRepo } from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import { roomOf } from "./room";
import { picturesFor } from "./tagPictureService";
import { readTag } from "./tagService";

/**
 * One person, two tags (§5f "One person, two tags"): the pairs of performers the worker took for
 * one person, and what an administrator says of each. Merging is the vocabulary's own merge;
 * here are only Later, Different people and Bring back, each undone by the next.
 *
 * Administrators only: merging is theirs (§5b), and so is the question.
 */

const requireAdmin = (auth: AuthContext): void => {
    if (!auth.scopes.includes("admin")) {
        throw new AuthorizationError(
            "Only an administrator can say whether two tags are one person"
        );
    }
};

const listOf = (state: samePersonRepo.SamePersonState | null): SamePersonList => state ?? "waiting";

export const listSamePerson = (query: SamePersonQuery, auth: AuthContext): SamePersonPage => {
    requireAdmin(auth);

    const rows = samePersonRepo.pairs(roomOf(auth));
    const counts = { waiting: 0, later: 0, different: 0 };

    for (const row of rows) counts[listOf(row.state)] += 1;

    const shown = rows.filter((row) => listOf(row.state) === query.list);
    const tagIds = [...new Set(shown.flatMap((row) => [row.tagId, row.otherTagId]))];
    const items = samePersonRepo.itemCounts(tagIds);
    const pictures = picturesFor(tagIds, auth);
    const side = (tagId: string) => ({
        tag: { ...readTag(tagId), mediaCount: items.get(tagId) ?? 0 },
        pictureUrl: pictures.get(tagId)?.smallUrl ?? null,
    });

    return {
        pairs: shown.map((row): SamePersonPair => ({
            performer: side(row.tagId),
            other: side(row.otherTagId),
            kind: row.kind,
            similarity: row.similarity,
            items: row.items,
            outOf: row.outOf,
            list: listOf(row.state),
            since:
                row.state === "later" && row.items !== null && row.decidedItems !== null
                    ? Math.max(0, row.items - row.decidedItems)
                    : null,
        })),
        counts,
    };
};

/** The stored pair, either way round, in the request's room; another room's reads as gone (§21). */
const pairOf = (input: SamePersonBringBackInput, auth: AuthContext): samePersonRepo.PairRow => {
    const pair = samePersonRepo.findPair(input.tagId, input.otherTagId);

    if (!pair || pair.domain !== roomOf(auth)) {
        throw new NotFoundError("Those two are not a pair any more");
    }

    return pair;
};

export const decideSamePerson = (input: SamePersonDecideInput, auth: AuthContext): void => {
    requireAdmin(auth);

    const pair = pairOf(input, auth);

    samePersonRepo.decide({
        tagId: pair.tagId,
        otherTagId: pair.otherTagId,
        state: input.state,
        items: pair.items,
        userId: auth.userId,
    });
};

export const bringBackSamePerson = (input: SamePersonBringBackInput, auth: AuthContext): void => {
    requireAdmin(auth);

    const pair = pairOf(input, auth);

    samePersonRepo.bringBack(pair.tagId, pair.otherTagId);
};

/** What the Review link says. Zero for anybody who could not act on it. */
export const samePersonWaiting = (auth: AuthContext): SamePersonWaiting => ({
    waiting:
        auth.scopes.includes("admin") && auth.domain ? samePersonRepo.waitingCount(auth.domain) : 0,
});
