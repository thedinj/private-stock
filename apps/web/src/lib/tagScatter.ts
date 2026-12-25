/**
 * The arithmetic behind `TagScatter`, the one drawing of tags by how many videos they hold
 * against how the viewer rates them: the Insights taste quadrant (§14i).
 */

/** Where videos fall across, as a fraction 0-1 of the plot's width. */
export interface VideosAxis {
    at: (videos: number) => number;
    /** The powers of ten inside the axis, to label. */
    ticks: number[];
}

/**
 * Videos across on a log scale, since a facet runs from one video to thousands. `log(1 + n)`
 * rather than `log(n)` so a tag of photos alone (no videos) still has a place, on the left edge.
 *
 * `from` is the left edge (0 unless every point is known to hold more).
 */
export const videosAxis = (
    counts: readonly number[],
    { from = 0 }: { from?: number } = {}
): VideosAxis => {
    const lo = Math.log10(1 + from);
    const hi = Math.log10(1 + Math.max(from, ...counts));
    const span = hi - lo;
    const top = Math.max(0, ...counts);

    return {
        at: (videos) => (span === 0 ? 0.5 : (Math.log10(1 + videos) - lo) / span),
        ticks: [1, 10, 100, 1000, 10000, 100000].filter((tick) => tick >= from && tick <= top),
    };
};

/**
 * A small fixed offset from an id, in pixels, so points with equal figures spread into a cloud
 * -- and the same cloud each time -- rather than stacking into one dot.
 */
export const nudge = (id: string): [number, number] => {
    let hash = 2166136261;

    for (let i = 0; i < id.length; i++) {
        hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
    }

    return [((hash & 0xff) / 255 - 0.5) * 10, (((hash >>> 8) & 0xff) / 255 - 0.5) * 8];
};
