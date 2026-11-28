"use client";

import { useEffect } from "react";

import { ACTIVITY_PING_MS } from "@private-stock/core";

import { useAuth } from "@/lib/api/AuthProvider";
import { api } from "@/lib/api/client";

/** What counts as somebody being here: a hand on the page. Not a mouse merely resting on it. */
const SIGNS = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;

/**
 * Tells the server somebody is using the site, so background work stands aside (§7c "Out of the
 * way while you are here").
 *
 * Only for a tab that is visible and was touched since the last ping: a tab left open on a
 * screen nobody is looking at must not hold the library's processing all night. Watching a video
 * needs no touch -- the stream's own requests say it (`/api/media/:id/stream`) -- which covers a
 * phone that went to sleep casting to the TV as well.
 *
 * At most one ping a minute (`ACTIVITY_PING_MS`); a failed one is not retried, since the next
 * touch sends another. Renders nothing. Mounted once, around everything, so the tasting and the
 * showcase count as well.
 */
export const ActivityBeacon: React.FC = () => {
    const { user } = useAuth();

    useEffect(() => {
        if (!user) {
            return;
        }

        let sentAt = 0;

        const sign = (): void => {
            const now = Date.now();

            if (document.visibilityState !== "visible" || now - sentAt < ACTIVITY_PING_MS) {
                return;
            }

            sentAt = now;
            void api("/api/activity", { method: "POST" }).catch(() => undefined);
        };

        for (const name of SIGNS) {
            window.addEventListener(name, sign, { capture: true, passive: true });
        }

        // Opening the app, or coming back to it, is a sign too.
        sign();
        document.addEventListener("visibilitychange", sign);

        return () => {
            for (const name of SIGNS) {
                window.removeEventListener(name, sign, { capture: true });
            }
            document.removeEventListener("visibilitychange", sign);
        };
    }, [user]);

    return null;
};
