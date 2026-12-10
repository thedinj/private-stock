"use client";

import { useCallback, useEffect, useState } from "react";

import { newShuffleSeed } from "./libraryQuery";

/**
 * How much the showcase and the tasting favour what you have not seen (§14j).
 *
 * `any` is the set as the page has it. `first` deals it as an unseen-first shuffle -- never
 * opened, then not seen for two months, then the rest. `only` keeps to what was never opened,
 * in the page's own order.
 */
export type Freshness = "any" | "first" | "only";

const KEY = "ps:playFreshness";

export const isFreshness = (value: string | null): value is Freshness =>
    value === "any" || value === "first" || value === "only";

/**
 * The set's address with a freshness applied.
 *
 * A playlist keeps its own order and is left alone: "unseen first" is a way of dealing a
 * library set, and a list somebody arranged is not one.
 */
export const withFreshness = (params: URLSearchParams, freshness: Freshness): URLSearchParams => {
    const next = new URLSearchParams(params);

    if (freshness === "any" || next.has("playlist")) return next;

    if (freshness === "only") {
        next.set("watched", "never");
    } else {
        next.set("sort", "fresh");
        next.set("seed", String(newShuffleSeed()));
        next.delete("direction");
    }

    return next;
};

/**
 * The Play menu's freshness, remembered on this device: lean-back is a habit, and someone
 * working through what they have never seen will want it again tomorrow.
 *
 * Read after mount, like every preference here, so the server and the client agree about the
 * first markup.
 */
export const useFreshness = (): [Freshness, (freshness: Freshness) => void] => {
    const [freshness, setFreshness] = useState<Freshness>("any");

    useEffect(() => {
        try {
            const stored = localStorage.getItem(KEY);

            if (isFreshness(stored)) setFreshness(stored);
        } catch {
            // Private window or storage off: the default it already holds.
        }
    }, []);

    const remember = useCallback((next: Freshness) => {
        setFreshness(next);

        try {
            localStorage.setItem(KEY, next);
        } catch {
            // Not remembered; the choice still holds for this menu.
        }
    }, []);

    return [freshness, remember];
};
