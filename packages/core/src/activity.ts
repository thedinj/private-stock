/**
 * Background work stands aside while somebody is using the site (§7c "Out of the way while you
 * are here").
 *
 * The web records that someone was here -- a touch, a key, a scroll in a visible tab, or a
 * stream being read -- and the worker holds every automatic job while the last of those is
 * newer than `activeWindowMs()`. Requested work still runs.
 */

/** How long after the last sign of somebody that background work stays held. */
export const ACTIVE_WINDOW_MS = 10 * 60_000;

/**
 * The window in force: `ACTIVE_WINDOW_MS` in production, fifteen seconds in development, as the
 * startup grace does -- otherwise checking work on `pnpm dev` would hold the very processing it
 * was there to watch for ten minutes after every click.
 */
export const activeWindowMs = (): number =>
    process.env.NODE_ENV === "production" ? ACTIVE_WINDOW_MS : 15_000;

/**
 * How often a tab in use says so, at most. A tenth of the window: frequent enough that the
 * window never lapses under someone who is still here, rare enough to be no traffic at all.
 */
export const ACTIVITY_PING_MS = 60_000;

/** When background work may resume, given the last sign of somebody, or null if it already may. */
export const resumesAt = (lastActiveMs: number | null, nowMs: number): number | null => {
    if (lastActiveMs === null) {
        return null;
    }

    const until = lastActiveMs + activeWindowMs();

    return until > nowMs ? until : null;
};
