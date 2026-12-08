"use client";

import { useCallback, useState } from "react";

/**
 * State kept for the browser tab's session under `key` (§5f "Holds still"): what a review says of
 * its cards survives leaving for an item and coming Back, a reload, or the list being closed and
 * opened again — and is gone with the tab. Session storage, a convenience: refused or full, it is
 * ordinary state for the visit.
 *
 * A new `key` reads what that key keeps, so one component can move between people.
 */

const read = <T>(key: string, fallback: T): T => {
    if (typeof window === "undefined") return fallback;

    try {
        const kept = sessionStorage.getItem(key);

        return kept === null ? fallback : (JSON.parse(kept) as T);
    } catch {
        return fallback;
    }
};

const write = (key: string, value: unknown): void => {
    try {
        sessionStorage.setItem(key, JSON.stringify(value));
    } catch {
        // Full, or refused: kept for this render's life only.
    }
};

export const useKeptState = <T>(
    key: string,
    fallback: T
): [T, (next: T | ((current: T) => T)) => void] => {
    const [kept, setKept] = useState(() => ({ key, value: read(key, fallback) }));
    // Moved to another key: what that one keeps, read during render rather than after it.
    const current = kept.key === key ? kept : { key, value: read(key, fallback) };

    if (current !== kept) setKept(current);

    const set = useCallback(
        (next: T | ((value: T) => T)) =>
            setKept((was) => {
                const base = was.key === key ? was.value : read(key, fallback);
                const value = typeof next === "function" ? (next as (value: T) => T)(base) : next;

                write(key, value);

                return { key, value };
            }),
        // `fallback` is a starting value, read only where nothing is kept.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [key]
    );

    return [current.value, set];
};

/** Where a review's `visit` is kept. */
const visitKey = (scope: string): string => `ps:review:${scope}:visit`;

/** A review not on screen, to be read afresh when next opened: something said here changed it. */
export const forgetReviewVisit = (scope: string): void => {
    try {
        sessionStorage.removeItem(visitKey(scope));
    } catch {
        // Refused: nothing was kept to forget.
    }
};

/**
 * When a review's list was read (§5f "Holds still"): the `visit` its queries are keyed by, kept
 * for the session so coming back finds the same list and what was said of it. `renew` is Refresh.
 */
export const useReviewVisit = (scope: string): [number, () => void] => {
    const key = visitKey(scope);
    const [visit, setVisit] = useKeptState<number | null>(key, null);
    const [fresh] = useState(() => Date.now());

    if (visit === null) setVisit(fresh);

    return [visit ?? fresh, () => setVisit(Date.now())];
};
