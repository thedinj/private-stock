import type { HomeHero } from "@private-stock/core";

import { formatTimecode } from "@/lib/timecode";

/** The jumbotron when it is one picture: a still of the viewer's, or a random video. */
export type HeroLead = Extract<HomeHero, { type: "still" | "item" }>;

const formatDuration = (ms: number | null): string | null => {
    if (!ms || ms <= 0) return null;

    const totalSeconds = Math.round(ms / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    return hours > 0
        ? `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
        : `${minutes}:${String(seconds).padStart(2, "0")}`;
};

/**
 * What the single-picture jumbotron says about the one thing it offers (§14): a still of the
 * viewer's, which Play opens at its moment, or a random video.
 */
export const leadCopy = (lead: HeroLead) => {
    if (lead.type === "still") {
        const { still } = lead;

        return {
            mediaId: still.mediaId,
            title: still.mediaTitle,
            // The still itself: its rendering is a tile's width, and the single hero is the
            // screen's.
            picture: still.fullUrl as string | null,
            href: `/media/${still.mediaId}${still.atMs === null ? "" : `?at=${Math.round(still.atMs)}`}`,
            eyebrow: "Your still",
            facts: [still.label, still.atMs === null ? null : `at ${formatTimecode(still.atMs)}`],
        };
    }

    const { item } = lead;

    return {
        mediaId: item.id,
        title: item.title,
        picture: item.coverUrl,
        href: `/media/${item.id}`,
        eyebrow: "Something else",
        facts: [formatDuration(item.durationMs), item.height ? `${item.height}p` : null],
    };
};
