import {
    AuthorizationError,
    nameAutoTagSettingSchema,
    pickNameAutoTags,
    SETTING_KEYS,
    type AutoTagSwitch,
    type NameAutoTagPreview,
} from "@private-stock/core";
import { jobRepo, nameAutoTagRepo, settingRepo } from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import { roomOf } from "./room";

/**
 * Names tagging by themselves (§5d "Tagging from a name, by itself"): the switch, and what it
 * would tag now in this room, for looking over before it is on.
 *
 * Administrators only: what it writes is the library's tags, which only they may file things
 * under, and its decisions are in History, which only they see.
 */

const requireAdmin = (auth: AuthContext): void => {
    if (!auth.scopes.includes("admin")) {
        throw new AuthorizationError("Only an administrator can let names tag by themselves");
    }
};

/** Run soon after it is turned on, ahead of the background work. */
const SWITCHED_ON_PRIORITY = 50;

const enabled = (): boolean =>
    nameAutoTagSettingSchema.safeParse(settingRepo.get(SETTING_KEYS.nameAutoTag, {})).data
        ?.enabled === true;

export const nameAutoTagPreview = (auth: AuthContext): NameAutoTagPreview => {
    requireAdmin(auth);

    const pairs = nameAutoTagRepo.candidates(roomOf(auth));
    const picked = pickNameAutoTags(
        pairs,
        nameAutoTagRepo.performers([...new Set(pairs.map((pair) => pair.tagId))])
    );
    const performers = [...picked]
        .map(([tagId, { name, mediaIds }]) => ({ tagId, name, items: mediaIds.length }))
        .sort((a, b) => b.items - a.items || a.name.localeCompare(b.name));

    return {
        enabled: enabled(),
        performers,
        items: performers.reduce((sum, performer) => sum + performer.items, 0),
    };
};

export const switchNameAutoTag = (
    input: AutoTagSwitch,
    auth: AuthContext
): { enabled: boolean } => {
    requireAdmin(auth);

    settingRepo.set(SETTING_KEYS.nameAutoTag, {
        enabled: input.enabled,
        byUserId: input.enabled ? auth.userId : null,
        since: input.enabled ? new Date().toISOString() : null,
    });

    if (input.enabled) jobRepo.requestKind("nameAutoTag", auth.userId, SWITCHED_ON_PRIORITY);

    return { enabled: input.enabled };
};
