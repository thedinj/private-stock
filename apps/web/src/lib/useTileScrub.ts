"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { cueAt, type SpriteCue } from "@private-stock/core";

import { useSpriteCues } from "@/lib/api/sprites";

/**
 * Skimming a gallery tile: the pointer's place across the picture is a place in the video, and
 * the tile shows that frame from the sprite sheet (§14b "Skimming a gallery tile").
 *
 * **Nothing is fetched until the hover settles.** The grid's list query does not carry the
 * sprite track -- the gallery is the only reader, and only of the one tile under the pointer, so
 * an extra join on the hottest query in the app would be paid sixty times a page for a feature
 * used once. The track is asked for by name instead, unversioned, when `active` turns on (the
 * same hover intent that starts a preview). Its cues name versioned sheet URLs, so the sheets
 * still cache for a year.
 *
 * **One sheet decoded at a time, and only while hovered.** A 2000 px sheet is ~9 MB of bitmap;
 * that is why look matches are cut on the server (`spriteTileService`). Here only the tile under
 * the pointer holds one, and it lets go when the pointer leaves. Asking the server for a cut per
 * frame instead would put dozens of cuts in its one-at-a-time line for a single sweep.
 *
 * **A frame is shown only once its sheet has decoded**, so a long film crossing onto its second
 * sheet holds the last frame rather than flashing the cover.
 *
 * State changes once per cue, not once per pointer move: a hundred cues across a 300 px tile is
 * a re-render every few pixels, and a move that stays inside a cue sets the same object, which
 * React drops.
 */

export interface ScrubFrame {
    cue: SpriteCue;
    /** The sheet's real size, read from the decoded image: the last sheet may be short. */
    sheetWidth: number;
    sheetHeight: number;
}

export const useTileScrub = (
    mediaId: string,
    durationMs: number | null,
    active: boolean
): {
    /** The frame to draw over the tile, or null when the tile is not being skimmed. */
    frame: ScrubFrame | null;
    /**
     * Whether the video's frames are upright or square, known once the track has loaded. Read
     * from the sprite tiles rather than the probed width and height, which ignore a phone's
     * rotation: the sprites are drawn the way the video plays.
     */
    upright: boolean;
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => void;
    onPointerLeave: () => void;
} => {
    const { data: cues } = useSpriteCues(active ? `/api/art/${mediaId}/spriteVtt` : null);
    const [cue, setCue] = useState<SpriteCue | null>(null);
    // Sheet URL -> its decoded size. Kept across hovers of this tile: a decoded sheet the
    // browser has evicted is a cache hit to decode again, not a request.
    const sheets = useRef(new Map<string, { width: number; height: number }>());
    const [, setLoaded] = useState(0);
    const shown = useRef<ScrubFrame | null>(null);

    const onPointerMove = useCallback(
        (event: React.PointerEvent<HTMLElement>) => {
            // A finger has no hover: touching a tile opens it, and the phone keeps its previews.
            if (event.pointerType !== "mouse" || !cues || cues.length === 0 || !durationMs) {
                return;
            }

            const bounds = event.currentTarget.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));

            setCue(cueAt(cues, ratio * durationMs));
        },
        [cues, durationMs]
    );

    const onPointerLeave = useCallback(() => setCue(null), []);

    useEffect(() => {
        if (!active) {
            setCue(null);
        }
    }, [active]);

    // Decode the sheet the cue is on, once.
    const url = cue?.url ?? null;

    useEffect(() => {
        if (!url || sheets.current.has(url)) {
            return;
        }

        let cancelled = false;
        const image = new Image();

        image.src = url;
        image
            .decode()
            .then(() => {
                sheets.current.set(url, {
                    width: image.naturalWidth,
                    height: image.naturalHeight,
                });

                if (!cancelled) {
                    setLoaded((count) => count + 1);
                }
            })
            .catch(() => {
                // No sheet is a tile that keeps playing its preview, not a broken one.
            });

        return () => {
            cancelled = true;
        };
    }, [url]);

    if (!cue) {
        shown.current = null;
    } else {
        const sheet = sheets.current.get(cue.url);

        if (sheet) {
            shown.current =
                shown.current?.cue === cue
                    ? shown.current
                    : { cue, sheetWidth: sheet.width, sheetHeight: sheet.height };
        }
    }

    const first = cues?.[0];
    const upright = active && first !== undefined && first.width / first.height < 4 / 3;

    return { frame: shown.current, upright, onPointerMove, onPointerLeave };
};
