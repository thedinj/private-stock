import { useCallback, useSyncExternalStore } from "react";

import { roomKey } from "./activeDomain";

/**
 * How a Tags page lays its tags out (§6 "Tags: three views"), remembered per facet on this
 * device.
 *
 * One set for every facet, so a performer and a keyword are browsed the same way; each facet
 * remembers its own, because people are found by face and places by name. Not in the address:
 * it is a habit of where somebody is sitting, like the playback preferences, and the filters and
 * the order -- which are -- carry across every view unchanged.
 */

export const TAG_VIEWS = ["pictures", "rows", "table"] as const;
export type TagView = (typeof TAG_VIEWS)[number];

export const TAG_VIEW_LABELS: Record<TagView, string> = {
    pictures: "Pictures",
    rows: "Rows",
    table: "Table",
};

/**
 * What a facet opens in until somebody picks: the most attractive view for it. Performers in
 * pictures, faces first; anything else is a row, which shows a place's or a word's range.
 */
export const defaultTagView = (kind: string): TagView =>
    kind === "performer" ? "pictures" : "rows";

const keyFor = (kind: string) => roomKey(`ps:tagView:${kind}`);

/** What Pictures was stored as until 2026-12-25, when Tiles was still a second wall of them. */
const FORMER_PICTURES = ["hang", "tiles"];

/** A stored view read back; anything unrecognised is no choice at all. */
export const parseTagView = (stored: string | null): TagView | null =>
    stored !== null && FORMER_PICTURES.includes(stored)
        ? "pictures"
        : (TAG_VIEWS.find((view) => view === stored) ?? null);

const listeners = new Set<() => void>();
/** This page's choices, for a browser that will not store them: they hold until it is left. */
const unstored = new Map<string, TagView>();

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    window.addEventListener("storage", listener);

    return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", listener);
    };
};

const read = (kind: string): string | null => {
    try {
        return localStorage.getItem(keyFor(kind)) ?? unstored.get(kind) ?? null;
    } catch {
        // Private window or storage off: this page's choice, else the facet's own view.
        return unstored.get(kind) ?? null;
    }
};

/**
 * The facet's view and a way to change it. Null while the server renders and through the first
 * client render, so a page that remembers Table does not draw Pictures first and swap it.
 */
export const useTagView = (kind: string): [TagView | null, (view: TagView) => void] => {
    const stored = useSyncExternalStore(
        subscribe,
        () => read(kind) ?? "",
        () => null
    );
    const view = stored === null ? null : (parseTagView(stored) ?? defaultTagView(kind));

    const choose = useCallback(
        (next: TagView) => {
            unstored.set(kind, next);

            try {
                localStorage.setItem(keyFor(kind), next);
            } catch {
                // Not remembered past this page; `unstored` holds it until then.
            }

            listeners.forEach((listener) => listener());
        },
        [kind]
    );

    return [view, choose];
};
