/**
 * The geometry of the Insights charts (§14i "At a glance"), kept apart from the drawing so it is
 * tested without a browser. Nothing here counts anything: the figures are the worker's.
 */

export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/**
 * A squarified treemap (Bruls, Huizing, van Wijk): `values`, largest first, laid into a `w` by
 * `h` box as rectangles as close to square as the order allows. Returned in the order given.
 */
export const squarify = (values: number[], w: number, h: number): Rect[] => {
    const total = values.reduce((sum, value) => sum + value, 0);

    if (total <= 0 || w <= 0 || h <= 0) return values.map(() => ({ x: 0, y: 0, w: 0, h: 0 }));

    const scale = (w * h) / total;
    const areas = values.map((value) => value * scale);
    const out: Rect[] = [];
    let box = { x: 0, y: 0, w, h };
    let row: number[] = [];

    const worst = (row: number[], side: number): number => {
        const sum = row.reduce((total, area) => total + area, 0);
        const max = Math.max(...row);
        const min = Math.min(...row);

        return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));
    };

    const lay = (row: number[]): void => {
        const sum = row.reduce((total, area) => total + area, 0);
        const wide = box.w >= box.h;
        const thickness = wide ? sum / box.h : sum / box.w;
        let offset = 0;

        for (const area of row) {
            const length = area / thickness;

            out.push(
                wide
                    ? { x: box.x, y: box.y + offset, w: thickness, h: length }
                    : { x: box.x + offset, y: box.y, w: length, h: thickness }
            );
            offset += length;
        }

        box = wide
            ? { x: box.x + thickness, y: box.y, w: box.w - thickness, h: box.h }
            : { x: box.x, y: box.y + thickness, w: box.w, h: box.h - thickness };
    };

    for (const area of areas) {
        const side = Math.min(box.w, box.h);

        if (row.length === 0 || worst([...row, area], side) <= worst(row, side)) {
            row.push(area);
        } else {
            lay(row);
            row = [area];
        }
    }

    if (row.length > 0) lay(row);

    return out;
};

/**
 * `cells` squares shared out by value, by largest remainder: each part's whole cells first,
 * then the spare ones to the largest fractions. A part too small for a cell gets none -- the
 * legend beside the waffle says its exact share. Returns each cell's key, in the parts' order.
 */
export const waffleCells = <K extends string>(
    parts: { key: K; value: number }[],
    cells = 100
): K[] => {
    const total = parts.reduce((sum, part) => sum + part.value, 0);

    if (total <= 0) return [];

    const shares = parts.map((part) => (part.value / total) * cells);
    const counts = shares.map(Math.floor);
    const spare = cells - counts.reduce((sum, n) => sum + n, 0);

    shares
        .map((share, index) => ({ index, fraction: share - Math.floor(share) }))
        .sort((a, b) => b.fraction - a.fraction || a.index - b.index)
        .slice(0, spare)
        .forEach(({ index }) => {
            counts[index] = (counts[index] ?? 0) + 1;
        });

    return parts.flatMap((part, index) => Array<K>(counts[index] ?? 0).fill(part.key));
};

/** The four corners of the taste quadrant. */
export type Corner = "gems" | "core" | "overstock" | "shrug";

/**
 * Which corner a performer is in: many videos or few (at or above the plotted median), and a
 * share of 4-5★ at or above the person's own across everything they rated, or below it.
 */
export const cornerOf = (
    videos: number,
    share: number,
    split: { videos: number; share: number }
): Corner => {
    if (videos >= split.videos) return share >= split.share ? "core" : "overstock";

    return share >= split.share ? "gems" : "shrug";
};

/** The median of some numbers, or 0 for none. */
export const median = (values: number[]): number => {
    if (values.length === 0) return 0;

    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);

    return sorted.length % 2 === 1
        ? (sorted[middle] ?? 0)
        : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
};

export interface CalendarDay {
    /** `YYYY-MM-DD`. */
    day: string;
    /** Column: weeks since the first Monday-started week of the year. */
    week: number;
    /** Row: Monday 0 to Sunday 6. */
    weekday: number;
    count: number;
}

/**
 * Every day of a year as calendar cells, weeks as columns starting Monday, with its count. In
 * UTC throughout, as the days were counted.
 */
export const calendarYear = (year: number, counts: Map<string, number>): CalendarDay[] => {
    const days: CalendarDay[] = [];
    const first = Date.UTC(year, 0, 1);
    const offset = (new Date(first).getUTCDay() + 6) % 7;

    for (let time = first; new Date(time).getUTCFullYear() === year; time += 86_400_000) {
        const date = new Date(time);
        const day = date.toISOString().slice(0, 10);
        const index = Math.round((time - first) / 86_400_000) + offset;

        days.push({
            day,
            week: Math.floor(index / 7),
            weekday: index % 7,
            count: counts.get(day) ?? 0,
        });
    }

    return days;
};

/**
 * Three thresholds splitting the days that have any into four shades, by quartile -- a scale
 * that suits a library saved in bursts, where an even split by count would leave every day but
 * the largest the palest shade. A day's level is how many thresholds it reaches (0 for none).
 */
export const calendarLevels = (counts: number[]): number[] => {
    const some = counts.filter((count) => count > 0).sort((a, b) => a - b);

    if (some.length === 0) return [1, 1, 1];

    const at = (q: number): number =>
        some[Math.min(some.length - 1, Math.floor(q * some.length))] ?? 1;

    return [at(0.25), at(0.5), at(0.75)];
};

export const levelOf = (count: number, thresholds: number[]): number =>
    count === 0 ? 0 : 1 + thresholds.filter((threshold) => count > threshold).length;
