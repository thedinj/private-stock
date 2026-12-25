import { roomKey } from "@/lib/activeDomain";
import { isScreenshotMode } from "@/lib/screenshotMode";

/**
 * The last name entered into a tag box, for `=` to bring back (§14b "One box for typing a tag").
 *
 * Per browser, and one for each facet. Per room, because a name belongs to one, and per
 * account, because a private keyword is nobody else's to see. A convenience rather than a record: where storage is refused, `=` does nothing.
 */
const keyFor = (kind: string, userId: string): string => roomKey(`ps:lastTag:${userId}:${kind}`);

export const readLastTag = (kind: string, userId: string): string | null => {
    if (isScreenshotMode()) return null;

    try {
        return localStorage.getItem(keyFor(kind, userId));
    } catch {
        return null;
    }
};

export const saveLastTag = (kind: string, userId: string, name: string): void => {
    if (isScreenshotMode()) return;

    try {
        localStorage.setItem(keyFor(kind, userId), name);
    } catch {
        // Storage refused.
    }
};
