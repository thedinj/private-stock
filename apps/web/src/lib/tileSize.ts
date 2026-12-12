import { GRID_GAP } from "./gridGeometry";
import { snapChoice } from "./snapChoice";

/**
 * How big a tile is drawn, chosen by the viewer (§14b, "Tile size").
 *
 * **Steps, not pixels.** The grid fills its rows (`auto-fill` with `1fr`), so a tile's real width
 * changes only when a column comes or goes. A continuous slider would do nothing for most of its
 * travel and then jump; eight steps each change something.
 *
 * **Each step is a width and a floor on columns.** The width decides on a desktop, where it holds
 * the tile's size steady as the window or the filter column changes. The floor decides on a
 * phone, where a bare width is four pixels from the wrong answer (§14b, "What a phone actually
 * broke") -- so a phone gets three, two or one across for certain, never by accident.
 *
 * **One size for both layouts.** Gallery's tiles are Grid's, at every step: switching between them
 * changes what a tile does (a preview plays), never how big it is or where it sits.
 */
export const TILE_STEPS = [
    { width: 130, minCols: 3 },
    { width: 160, minCols: 2 },
    { width: 190, minCols: 2 },
    { width: 240, minCols: 1 },
    { width: 300, minCols: 1 },
    { width: 380, minCols: 1 },
    { width: 480, minCols: 1 },
    // Covers are made 640 wide: past that they would be enlarged.
    { width: 640, minCols: 1 },
] as const;

export type TileStep = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

const STEP_CHOICES: readonly TileStep[] = [0, 1, 2, 3, 4, 5, 6, 7];

export const DEFAULT_TILE_STEP: TileStep = 2;

export const LARGEST_TILE_STEP: TileStep = 7;

export const snapTileStep = (value: number | string | null | undefined): TileStep =>
    snapChoice(value, STEP_CHOICES, DEFAULT_TILE_STEP);

/**
 * What a sized grid reads from (`SIZED_TRACKS`), as the custom properties on its own style.
 */
export const tileGridVars = (
    step: TileStep
): Record<"--tile-w" | "--tile-cols" | "--tile-gaps", string> => {
    const { width, minCols } = TILE_STEPS[step];

    return {
        "--tile-w": `${width}px`,
        "--tile-cols": String(minCols),
        "--tile-gaps": `${(minCols - 1) * GRID_GAP}px`,
    };
};
