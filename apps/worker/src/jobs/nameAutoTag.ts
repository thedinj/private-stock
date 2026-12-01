import { nameAutoTagSettingSchema, pickNameAutoTags, SETTING_KEYS } from "@private-stock/core";
import {
    changeLogRepo,
    faceDecisionRepo,
    nameAutoTagRepo,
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

export const runNameAutoTag = async (): Promise<void> => {
    const setting = nameAutoTagSettingSchema.safeParse(
        settingRepo.get(SETTING_KEYS.nameAutoTag, {})
    );

    if (!setting.success || !setting.data.enabled || !setting.data.byUserId) return;

    const byUserId = setting.data.byUserId;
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

                // Tags are in the search document, and an open grid is told as an edit tells it.
                searchRepo.requestReindex(mediaIds);
                changeLogRepo.recordMany(
                    mediaIds.map((mediaId) => ({
                        entity: "media",
                        entityId: mediaId,
                        op: "update",
                        detail: "tags:names",
                    }))
                );
            }
        );

        since = await breathe(since);
    }

    if (tagged > 0) {
        console.log(`Names tagged ${tagged} item(s) for ${picked.size} performer(s)`);
    }
};
