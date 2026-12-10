import { api } from "@/lib/api/client";

/**
 * Tells the server a taste of this item played to its end (§14j): the item has been opened,
 * though not watched, so it leaves "Never opened" and an unseen-first tasting moves on from it.
 *
 * A skipped taste says nothing -- passing something over is not having seen it. Fire and
 * forget, like the player's own view ping, with `keepalive` so the last taste survives the page
 * being closed on it.
 */
export const recordTaste = (mediaId: string): void => {
    void api(`/api/media/${encodeURIComponent(mediaId)}/progress`, {
        method: "PUT",
        body: JSON.stringify({ tasted: true }),
        keepalive: true,
    }).catch(() => {
        // A convenience; a failed save must never interrupt the tasting.
    });
};
