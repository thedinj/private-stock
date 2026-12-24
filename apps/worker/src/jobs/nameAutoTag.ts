import {
    NAME_SCREEN_TRUST_FIELDS,
    nameAutoTagSettingSchema,
    pickNameAutoTags,
    screenNameTags,
    SETTING_KEYS,
    squashName,
} from "@private-stock/core";
import {
    changeLogRepo,
    db,
    faceDecisionRepo,
    nameAutoTagRepo,
    ocrTagMatchRepo,
    searchRepo,
    settingRepo,
    tagBatchRepo,
} from "@private-stock/db";

import { breathe } from "../eventLoop.js";

/**
 * Names tagging by themselves (§5d "Tagging from a name, by itself").
 *
 * While an administrator has it on, every item whose filename, title or metadata names a
 * performer whose name passes the rule (`nameAutoTags`) is tagged with them. One batch per
 * performer, in the undo list of whoever turned it on, recorded as the app's decision so History
 * lists it and "Wrong" takes it back -- saying "not them" on those items, so it is never tried
 * again. Written as `source = 'filename'`, which nothing counts as a person's choice: a performer
 * cannot earn the rule's trust from what the rule itself tagged.
 *
 * Runs after every library-wide name match, every hour for what the index stage matched since,
 * and at once when it is turned on.
 */

/** Tags are in the search document, and an open grid is told as an edit tells it. */
const tagsChanged = (mediaIds: readonly string[], detail: string): void => {
    searchRepo.requestReindex([...mediaIds]);
    changeLogRepo.recordMany(
        mediaIds.map((mediaId) => ({ entity: "media", entityId: mediaId, op: "update", detail }))
    );
};

/**
 * A name on screen (§5d "A full name on screen", "A one-word name on screen"): where what was read
 * is or holds a performer's full name -- or the one-word name of a performer who has earned it --
 * accept the pair as a person would, once. From then on it is an ordinary rule: what it tags is under
 * Tagged for you, and withdrawing it from Rules leaves it to people. Items refused for them are
 * left out. Returns the items tagged.
 */
const acceptScreenNames = async (byUserId: string): Promise<number> => {
    let since = Date.now();
    let tagged = 0;

    const untouched = ocrTagMatchRepo.untouchedNames();
    const performerIds = untouched
        .filter((pair) => pair.tagKind === "performer")
        .map((pair) => pair.tagId);
    const trust = new Map(
        nameAutoTagRepo
            .performers([...new Set(performerIds)], NAME_SCREEN_TRUST_FIELDS)
            .map((performer) => [performer.tagId, performer])
    );

    for (const pair of untouched.filter((p) => screenNameTags(p, trust.get(p.tagId)))) {
        const waiting = ocrTagMatchRepo.pendingMediaIds(pair.id);
        const refused = new Set(ocrTagMatchRepo.refusedOf(pair.tagId, waiting));
        const mediaIds = waiting.filter((id) => !refused.has(id));

        db.transaction(() => {
            ocrTagMatchRepo.addSkips(pair.id, [...refused]);

            // Nobody left to tag: not worth making a rule of.
            if (mediaIds.length === 0) return;

            const own = squashName(pair.matchedText) === squashName(pair.tagName);
            const from =
                pair.kind === "near"
                    ? `"${pair.matchedText}", a misreading of their name on screen`
                    : own
                      ? "their name on screen"
                      : `"${pair.matchedText}" on screen, a name of theirs`;

            const { batchId, assigned } = tagBatchRepo.applyAssignments({
                userId: byUserId,
                scope: null,
                summary: `${pair.tagName} on ${mediaIds.length} ${mediaIds.length === 1 ? "item" : "items"}, tagged from ${from}`,
                assignments: mediaIds.map((mediaId) => ({ mediaId, tagId: pair.tagId })),
                source: "ocr",
            });

            ocrTagMatchRepo.decide([pair.id], "accepted", byUserId, batchId);
            tagsChanged(mediaIds, "tags:ocr");
            tagged += assigned;
        })();

        // Outside the transaction, as every recount is (§5d "Counts").
        ocrTagMatchRepo.recountPending([
            pair.id,
            ...ocrTagMatchRepo.pairsTouching(mediaIds, [pair.tagId]),
        ]);
        since = await breathe(since);
    }

    return tagged;
};

/** Whoever turned the rule on, while it is on; null while it is off. */
const switchedOnBy = (): string | null => {
    const setting = nameAutoTagSettingSchema.safeParse(
        settingRepo.get(SETTING_KEYS.nameAutoTag, {})
    );

    return setting.success && setting.data.enabled ? (setting.data.byUserId ?? null) : null;
};

/**
 * Only the names on screen, queued as text is read -- by the `ocr` job and the desktop helper's
 * results -- so a pair the rule would accept is accepted before anybody sees it in To tag. The
 * hourly whole pass would get there too, but by then it had often been clicked by hand: 13 full
 * names in the four days before this. Cheap: one read of the pending pairs.
 */
export const runScreenNames = async (): Promise<void> => {
    const byUserId = switchedOnBy();

    if (!byUserId) return;

    const read = await acceptScreenNames(byUserId);

    if (read > 0) console.log(`Names on screen tagged ${read} item(s)`);
};

export const runNameAutoTag = async (): Promise<void> => {
    const byUserId = switchedOnBy();

    if (!byUserId) return;

    const pairs = nameAutoTagRepo.candidates(null);
    const picked = pickNameAutoTags(
        pairs,
        nameAutoTagRepo.performers([...new Set(pairs.map((pair) => pair.tagId))])
    );
    let since = Date.now();
    let tagged = 0;

    for (const [tagId, { name, mediaIds }] of picked) {
        faceDecisionRepo.record(
            { actor: "app", userId: byUserId, verdict: "is", tagId, surface: "byName" },
            () => {
                tagged += tagBatchRepo.applyAssignments({
                    userId: byUserId,
                    scope: null,
                    summary: `${name} on ${mediaIds.length} ${mediaIds.length === 1 ? "item" : "items"}, tagged from their name`,
                    assignments: mediaIds.map((mediaId) => ({ mediaId, tagId })),
                    source: "filename",
                }).assigned;

                tagsChanged(mediaIds, "tags:names");
            }
        );

        since = await breathe(since);
    }

    if (tagged > 0) {
        console.log(`Names tagged ${tagged} item(s) for ${picked.size} performer(s)`);
    }

    const read = await acceptScreenNames(byUserId);

    if (read > 0) console.log(`Full names on screen tagged ${read} item(s)`);
};
