import { utimes, writeFile } from "node:fs/promises";

import { activityFile, loadConfig } from "@private-stock/core/server";
import { warmHotTables } from "@private-stock/db";

import { keepLookIndex } from "./services/lookIndex";
import { keepPoseIndex } from "./services/poseIndex";

/**
 * Says somebody is using the site (§7c "Out of the way while you are here").
 *
 * Touches `activityFile`; the worker reads its time and holds background work for
 * `activeWindowMs()` after it. At most once every half minute from this process however many
 * requests arrive -- a video plays as a stream of range requests, and every one of them calls
 * this -- and never awaited by a caller: a slow disk delays the touch, not the request.
 *
 * Also what reads the tiles' tables back in when somebody arrives, and keeps a loaded look index
 * while they are here (`warmHotTables`, `keepLookIndex`, `keepPoseIndex`, §20).
 */
const TOUCH_EVERY_MS = 30_000;

const holder = globalThis as unknown as { privateStockActivityAt?: number };

export const markActive = (): void => {
    const now = Date.now();

    if (now - (holder.privateStockActivityAt ?? 0) < TOUCH_EVERY_MS) {
        return;
    }

    holder.privateStockActivityAt = now;
    warmHotTables();
    keepLookIndex();
    keepPoseIndex();

    const file = activityFile(loadConfig());
    const at = new Date(now);

    void utimes(file, at, at).catch(() =>
        // Not there yet: the first sign of anybody since the data directory was made.
        writeFile(file, "").catch(() => undefined)
    );
};
