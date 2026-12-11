import type { TagScope } from "@private-stock/core";

import { roomKey } from "@/lib/activeDomain";
import { isScreenshotMode } from "@/lib/screenshotMode";

/**
 * The last name entered into a tag box, for `=` to bring back (§14b "One box for typing a tag").
 *
 * Per browser, and one for each kind of box: each facet, with shared and private keywords apart.
 * Per room, because a name belongs to one, and per account, because a private keyword is nobody
 * else's to see. A convenience rather than a record: where storage is refused, `=` does nothing.
 */
const keyFor = (kind: string, scope: TagScope, userId: string): string =>
    roomKey(`ps:lastTag:${userId}:${kind}:${scope}`);

export const readLastTag = (kind: string, scope: TagScope, userId: string): string | null => {
    if (isScreenshotMode()) return null;

    try {
        return localStorage.getItem(keyFor(kind, scope, userId));
    } catch {
        return null;
    }
};

export const saveLastTag = (kind: string, scope: TagScope, userId: string, name: string): void => {
    if (isScreenshotMode()) return;

    try {
        localStorage.setItem(keyFor(kind, scope, userId), name);
    } catch {
        // Storage refused.
    }
};
