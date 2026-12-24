import {
    ConflictError,
    NotFoundError,
    ValidationError,
    matchedAlias,
    matchTagNames,
    normalizeText,
    type OcrChangeResult,
    type OcrCorrectionTarget,
    type OcrReadOn,
    type OcrReadOnRow,
    type OcrRecheck,
    type OcrRechecks,
    type OcrStringDismissInput,
    type OcrStringEditInput,
    type OcrStringUntagInput,
    type OcrTrustReadingsInput,
    nameAutoTagSettingSchema,
    SETTING_KEYS,
} from "@private-stock/core";
import {
    changeLogRepo,
    db,
    jobRepo,
    mediaTextRepo,
    ocrTagMatchRepo,
    searchRepo,
    settingRepo,
    tagRepo,
} from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import { notThem } from "./notThem";
import { tagsChangedOn } from "./ocrMatchHooks";
import { sampleOf } from "./ocrMatchService";
import { requireAdmin } from "./ocrReviewService";
import { roomOf } from "./room";

/**
 * Putting a mistake in what was read right (§5d "Putting a mistake right").
 *
 * An accept that corrects a misreading rewrites the string on every item showing it, and a wrong
 * one -- `lyrafae` accepted as a misreading of Pyra Fae before Lyra Fae was a name -- moves the
 * text, the search index and the tags together. Undoing the accept now puts the reading back
 * (`bulkTagService.undoBulkTag`); this is the rest:
 *
 * - **From the tag**: every string that names a performer or source, with its corrections, each
 *   correctable, restorable or taken off the tag's items as a whole string.
 * - **From the queue**: an accept's correction whose original reading names somebody outright
 *   now -- the name it was right about has been added since -- asks "Read right after all?".
 *
 * **Admin only**, like the rest of the OCR review: these change the library's text and tags.
 */

/** Strings that name one tag, listed whole: tens, so one list (§5d). */
const READ_ON_LIMIT = 200;

/** A public performer or source of this room, or a 404. */
const tagInRoom = (tagId: string, auth: AuthContext): tagRepo.TagRow => {
    const tag = tagRepo.findById(tagId);

    if (
        !tag ||
        tag.ownerId !== null ||
        tag.domain !== roomOf(auth) ||
        (tag.kind !== "performer" && tag.kind !== "source")
    ) {
        throw new NotFoundError("Tag not found");
    }

    return tag;
};

const reindex = (mediaIds: string[]): string[] => {
    const unique = [...new Set(mediaIds)];

    if (unique.length > 0) {
        searchRepo.requestReindex(unique);
    }

    return unique;
};

/**
 * Every string with a pair for the tag, each with the corrections among its findings. Strings
 * with a correction come first: they are where a wrong accept shows.
 */
export const readOn = (tagId: string, auth: AuthContext): OcrReadOn => {
    requireAdmin(auth);

    const tag = tagInRoom(tagId, auth);
    const strings = ocrTagMatchRepo.readOnTag(tagId, READ_ON_LIMIT);
    const corrections = ocrTagMatchRepo.correctionsOf(strings.map((row) => row.textNorm));
    const aliases = tagRepo.aliasesByTag([tagId]).get(tagId) ?? [];

    const rows = strings.map((row): OcrReadOnRow => ({
        textNorm: row.textNorm,
        text: row.text,
        itemCount: row.itemCount,
        taggedCount: row.taggedCount,
        matchId: row.matchId,
        kind: row.kind as OcrReadOnRow["kind"],
        matchedAlias: matchedAlias([row.matchedText], tag.name, aliases),
        state: row.state,
        sample: sampleOf(row.textNorm),
        corrections: corrections
            .filter((group) => group.textNorm === row.textNorm)
            .map((group) => ({
                originalText: group.originalText,
                itemCount: group.itemCount,
                batchId: group.batchUndoneAt === null ? group.batchId : null,
                batchAt: group.batchAt,
                batchUndone: group.batchUndoneAt !== null,
            })),
    }));

    return {
        rows: [
            ...rows.filter((row) => row.corrections.length > 0),
            ...rows.filter((row) => row.corrections.length === 0),
        ],
        trust:
            tag.kind === "source"
                ? { trusted: tagRepo.trustsReadings(tagId), namesSwitchOn: namesSwitchOn() }
                : null,
    };
};

/** Tagging from names, the switch a trusted source's pairs are accepted under (§5d). */
const namesSwitchOn = (): boolean =>
    nameAutoTagSettingSchema.safeParse(settingRepo.get(SETTING_KEYS.nameAutoTag, {})).data
        ?.enabled === true;

/** Ahead of the background work: the person who flipped it is waiting to see To tag empty. */
const TRUSTED_PRIORITY = 50;

/**
 * Trust a source's name on screen, misreadings too, or stop (§5d "A trusted source"). Trusting
 * runs the on-screen names pass at once, which accepts its waiting pairs as rules; stopping
 * leaves the rules already made, each withdrawn from Rules as before.
 */
export const setTrustReadings = (
    tagId: string,
    input: OcrTrustReadingsInput,
    auth: AuthContext
): void => {
    requireAdmin(auth);

    const tag = tagInRoom(tagId, auth);

    if (tag.kind !== "source") {
        throw new ValidationError("Only a source's name on screen can be trusted.");
    }

    tagRepo.setTrustReadings(tagId, input.trusted);

    if (input.trusted) {
        jobRepo.requestKind("screenNames", auth.userId, TRUSTED_PRIORITY);
    }
};

/**
 * Correct every finding of a string, on every item it is read on. Refused when it is read on more
 * items than the row said, as an accept is: the count is what the person agreed to change.
 */
export const editString = (input: OcrStringEditInput, auth: AuthContext): OcrChangeResult => {
    requireAdmin(auth);

    const rows = mediaTextRepo.scopeStrings([input.textNorm], "edit");
    const mediaIds = [...new Set(rows.map((row) => row.mediaId))];

    if (mediaIds.length !== input.expectedCount) {
        throw new ConflictError(
            `That text is now read on ${mediaIds.length} items rather than ${input.expectedCount}. ` +
                `Reload and try again.`
        );
    }

    if (rows.length === 0) {
        return { updated: 0, mediaIds: [] };
    }

    const text = input.text.replace(/\s+/g, " ");

    mediaTextRepo.editText(
        rows.map((row) => row.id),
        text,
        auth.userId
    );
    ocrTagMatchRepo.rematchStrings([input.textNorm, normalizeText(text)]);

    return { updated: rows.length, mediaIds: reindex(mediaIds) };
};

/**
 * Dismiss every finding of a string: it was never read, as far as search and the matcher are
 * concerned. Its pairs waiting for a decision go with it; a rule stays until it is withdrawn.
 * Undone per item from the details, where dismissed findings show to an administrator.
 */
export const dismissString = (input: OcrStringDismissInput, auth: AuthContext): OcrChangeResult => {
    requireAdmin(auth);

    const rows = mediaTextRepo.scopeStrings([input.textNorm], "dismiss");

    if (rows.length === 0) {
        return { updated: 0, mediaIds: [] };
    }

    mediaTextRepo.setReviewState(
        rows.map((row) => row.id),
        "dismissed",
        auth.userId
    );
    ocrTagMatchRepo.rematchStrings([input.textNorm]);

    return { updated: rows.length, mediaIds: reindex(rows.map((row) => row.mediaId)) };
};

/** Put the engine's reading back on a string's findings corrected from it. */
export const restoreCorrection = (
    input: OcrCorrectionTarget,
    auth: AuthContext
): OcrChangeResult => {
    requireAdmin(auth);

    const restored = mediaTextRepo.restoreString(input.textNorm, input.originalText);

    if (restored.mediaIds.length > 0) {
        ocrTagMatchRepo.rematchStrings(restored.textNorms);
    }

    return { updated: restored.mediaIds.length, mediaIds: reindex(restored.mediaIds) };
};

/** Keep an accept's correction as right: it is nobody's to undo now, and is not asked about. */
export const keepCorrection = (input: OcrCorrectionTarget, auth: AuthContext): OcrChangeResult => {
    requireAdmin(auth);

    const mediaIds = mediaTextRepo.keepCorrection(input.textNorm, input.originalText, auth.userId);

    return { updated: mediaIds.length, mediaIds: [...new Set(mediaIds)] };
};

/**
 * Take the tag off every item the string is read on: "Not them" for the whole string. The same
 * as taking it off each by hand -- refused for the performer, so nothing tags it back, and every
 * rule that would apply it is declined (§5d "A tag taken off is declined").
 */
export const untagString = (input: OcrStringUntagInput, auth: AuthContext): OcrChangeResult => {
    requireAdmin(auth);

    const tag = tagInRoom(input.tagId, auth);
    const mediaIds = ocrTagMatchRepo.taggedShowing(input.textNorm, tag.id);

    if (mediaIds.length !== input.expectedCount) {
        throw new ConflictError(
            `${mediaIds.length} items showing that text carry ${tag.name} now, rather than ` +
                `${input.expectedCount}. Reload and try again.`
        );
    }

    const removed = db.transaction((): string[] => {
        const off = mediaIds.filter((mediaId) => tagRepo.unassign(mediaId, tag.id, null) > 0);

        notThem(off, tag.id, auth.userId);
        changeLogRepo.recordMany(
            off.map((mediaId) => ({
                entity: "media",
                entityId: mediaId,
                op: "update",
                detail: `tags:${tag.kind}`,
            }))
        );
        searchRepo.requestReindex(off);

        return off;
    })();

    tagsChangedOn(removed, tag.kind, null, [tag.id]);

    return { updated: removed.length, mediaIds: removed };
};

/**
 * Accept corrections whose reading as it was names somebody outright now, who the correction
 * does not (§5d "Read right after all?"). Matched on demand: accepts that corrected something are
 * few, and a stored flag would go stale with every name added.
 */
export const listRechecks = (auth: AuthContext): OcrRechecks => {
    requireAdmin(auth);

    const groups = mediaTextRepo.acceptCorrections();

    if (groups.length === 0) {
        return { rows: [] };
    }

    const matcher = ocrTagMatchRepo.loadMatcher();
    const tags = new Map<string, tagRepo.TagRow | undefined>();
    const tagOf = (tagId: string): tagRepo.TagRow | undefined => {
        if (!tags.has(tagId)) {
            tags.set(tagId, tagRepo.findById(tagId));
        }

        return tags.get(tagId);
    };

    const rows = groups.flatMap((group): OcrRecheck[] => {
        const now = new Set(matchTagNames(group.text, matcher).map((match) => match.tagId));
        const namedNow = matchTagNames(group.originalText, matcher)
            .filter((match) => match.kind !== "near" && !now.has(match.tagId))
            .flatMap((match) => {
                const tag = tagOf(match.tagId);

                return tag && tag.domain === roomOf(auth)
                    ? [
                          {
                              tagId: tag.id,
                              tagName: tag.name,
                              tagKind: tag.kind,
                              matchedAlias: matchedAlias(
                                  [match.matchedText],
                                  tag.name,
                                  tagRepo.aliasesByTag([tag.id]).get(tag.id) ?? []
                              ),
                          },
                      ]
                    : [];
            });

        return namedNow.length === 0
            ? []
            : [
                  {
                      textNorm: group.textNorm,
                      text: group.text,
                      originalText: group.originalText,
                      itemCount: group.itemCount,
                      batchAt: group.batchAt,
                      namedNow,
                      sample: sampleOf(group.textNorm),
                  },
              ];
    });

    return { rows };
};
