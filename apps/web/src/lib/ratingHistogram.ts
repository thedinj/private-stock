/**
 * The heights of a ratings histogram's columns and of the ghost behind them (§6 "A tag's
 * ratings"), as percentages of the column box.
 *
 * **The ghost is the room's shape at the tag's size.** Drawn at its own counts it would be a
 * wall the tag's few ratings could not be read against. Scaled so that it holds as many
 * ratings as the tag, each ghost column is what the tag would show if it were rated exactly
 * like everything else in the room -- so a column standing above its ghost is a rating given
 * to this tag more often than usual, which is the whole question the keyword cards ask.
 *
 * The tallest of either sets the scale, so neither is ever clipped. A column with any ratings
 * keeps a sliver of height, so one rating among hundreds is still seen to be there.
 */
export interface HistogramColumn {
    /** Ratings at this many stars, and its column's height. */
    count: number;
    height: number;
    /** The ghost's height, or null when no ghost is drawn. */
    ghost: number | null;
}

/** The least a column with any ratings is drawn at, in percent. */
const MIN_VISIBLE = 4;

export const histogramColumns = (counts: number[], room?: number[]): HistogramColumn[] => {
    const rated = counts.reduce((sum, count) => sum + count, 0);
    const roomRated = room?.reduce((sum, count) => sum + count, 0) ?? 0;
    const ghost =
        room && roomRated > 0 && rated > 0
            ? room.map((count) => (count / roomRated) * rated)
            : null;
    const top = Math.max(1, ...counts, ...(ghost ?? []));
    const height = (value: number): number =>
        value > 0 ? Math.max(MIN_VISIBLE, (value / top) * 100) : 0;

    return counts.map((count, index) => ({
        count,
        height: height(count),
        ghost: ghost ? height(ghost[index] ?? 0) : null,
    }));
};
