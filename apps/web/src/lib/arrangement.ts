import { GRID_GAP } from "./gridGeometry";
import { GALLERY_SCALE, TILE_STEPS, type TileStep } from "./tileSize";

/**
 * How a browsing grid's tiles are shaped (§14b, "Arrangements").
 *
 * - `even`: every tile 16:9, cropped from its centre. The densest, and the easiest to read titles in.
 * - `wide`: every row one height; an upright picture takes one column and a landscape one two.
 * - `wall`: every picture in its own shape, in rows that span the page, titles on the picture.
 */
const ARRANGEMENTS = ["even", "wide", "wall"] as const;

export type Arrangement = (typeof ARRANGEMENTS)[number];

export const DEFAULT_ARRANGEMENT: Arrangement = "wide";

export const snapArrangement = (value: string | null): Arrangement =>
    ARRANGEMENTS.find((arrangement) => arrangement === value) ?? DEFAULT_ARRANGEMENT;

/** The box a tile's picture is drawn in. Without one, a tile is the ordinary 16:9. */
export interface TileShape {
    /** Width over height. */
    aspect: number;
    /** In pixels, where the arrangement fixes it; null where the picture fills its slot. */
    height: number | null;
    /** Show the whole picture over a blurred copy of itself, rather than cropping it to fill. */
    whole: boolean;
}

const DEFAULT_ASPECT = 16 / 9;

/** A picture's shape from its dimensions; 16:9 for one not probed yet. */
export const pictureAspect = (
    size: { width: number | null; height: number | null } | null
): number =>
    size?.width && size.height && size.width > 0 && size.height > 0
        ? size.width / size.height
        : DEFAULT_ASPECT;

/* ------------------------------------------------------------------ Double-width */

/** A Double-width column against an Even one at the same step: the tiles are so much taller. */
const WIDE_SCALE = 0.85;

/** A one-column tile's shape. Two columns of it, with their gap, come out close to 16:9. */
const CELL_ASPECT = 3 / 4;

/** Landscape enough for two columns; a near-square picture loses less in one. */
const WIDE_FROM = 1.15;

interface WideSlot {
    span: number;
    /** An upright picture widened to finish its row, which would crop to a band. */
    whole: boolean;
}

/**
 * How many columns each picture takes, **keeping their order exactly**.
 *
 * A row with one column left when the next picture needs two is finished by widening a tile
 * already in it: the last landscape one, which loses a strip top and bottom, or when the row is
 * all upright its last tile, shown whole. Letting the browser fill the gap (`dense`) pulls a later
 * item forward -- by one place on a desktop, but on a phone's two columns by however many
 * landscape items come first, and then the page disagrees with shift-select and the viewer's next.
 */
export const packWide = (aspects: readonly number[], columns: number): WideSlot[] => {
    const slots: WideSlot[] = [];
    let rowStart = 0;
    let used = 0;

    aspects.forEach((aspect, index) => {
        const span = aspect > WIDE_FROM ? Math.min(2, columns) : 1;

        if (used + span > columns) {
            if (used < columns) {
                const row = slots.slice(rowStart);
                const grown =
                    [...row].reverse().find((slot) => slot.span > 1) ?? row[row.length - 1];

                grown.whole = grown.span === 1;
                grown.span += columns - used;
            }

            rowStart = index;
            used = 0;
        }

        slots.push({ span, whole: false });
        used += span;
    });

    return slots;
};

interface WideLayout {
    columns: number;
    /** Of every picture, in pixels. */
    height: number;
    /** The width over height of a tile of this many columns. */
    aspectOf: (span: number) => number;
}

/** Double-width's columns and row height in a grid this wide. Never fewer than two columns. */
export const wideLayout = (width: number, step: TileStep, gallery: boolean): WideLayout => {
    const { width: base, minCols } = TILE_STEPS[step];
    const least = Math.max(2, gallery ? minCols - 1 : minCols);
    const target = base * WIDE_SCALE * (gallery ? GALLERY_SCALE : 1);
    const columns = Math.max(least, Math.floor((width + GRID_GAP) / (target + GRID_GAP)));
    const column = Math.max(1, (width - GRID_GAP * (columns - 1)) / columns);
    const height = column / CELL_ASPECT;

    return {
        columns,
        height,
        aspectOf: (span) => (column * span + GRID_GAP * (span - 1)) / height,
    };
};

/* ------------------------------------------------------------------ Wall */

/** A wall has no captions between its rows, so its pictures sit closer together. */
export const WALL_GAP = 6;

/** The height a wall's rows are near: each is scaled until it spans the page. */
export const wallRowHeight = (step: TileStep, gallery: boolean): number =>
    // Not the whole of Gallery's scale: a row is already taller than a tile of the same step.
    Math.round(TILE_STEPS[step].width * 1.15 * (gallery ? 1.4 : 1));

/* ------------------------------------------------------------------ Shelves */

/** A shelf's pictures stay wide enough to carry a title under them, and never become bands. */
const SHELF_MIN_ASPECT = 0.8;
const SHELF_MAX_ASPECT = 2;

interface ShelfTile {
    width: number;
    height: number;
}

/**
 * A shelf: the leading pictures that make whole rows, two of them, or three on a phone.
 *
 * Each picture keeps its shape and each row spans the shelf, broken wherever leaves it nearer the
 * height asked for. Fewer come back than went in: what does not fit is not on the shelf. A shelf
 * that runs out keeps its last row's height rather than stretching three pictures across the page.
 */
export const shelfTiles = (pictures: readonly number[], width: number): ShelfTile[] => {
    const phone = width < 640;
    const target = phone ? 150 : 160;
    const tiles: ShelfTile[] = [];
    const heightOf = (aspects: number[]): number =>
        (width - GRID_GAP * (aspects.length - 1)) / aspects.reduce((sum, aspect) => sum + aspect);

    let next = 0;

    for (let row = 0; row < (phone ? 3 : 2) && next < pictures.length; row++) {
        const aspects: number[] = [];

        while (next < pictures.length) {
            const aspect = Math.min(SHELF_MAX_ASPECT, Math.max(SHELF_MIN_ASPECT, pictures[next]));
            const without = aspects.length > 0 ? heightOf(aspects) : Infinity;
            const height = heightOf([...aspects, aspect]);

            // Past the mark: end the row on whichever side of it is nearer, in proportion.
            if (height < target && without / target < target / height) break;

            aspects.push(aspect);
            next++;

            if (height <= target) break;
        }

        const natural = heightOf(aspects);
        const height = next === pictures.length && natural > target * 1.4 ? target : natural;

        tiles.push(...aspects.map((aspect) => ({ width: aspect * height, height })));
    }

    return tiles;
};
