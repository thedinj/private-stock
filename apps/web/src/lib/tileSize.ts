import { GRID_GAP } from "./gridGeometry";
import { snapChoice } from "./snapChoice";

/**
 * How big a tile is drawn, chosen by the viewer (§14b, "Tile size").
 *
 * **Steps, not pixels.** The grid fills its rows (`auto-fill` with `1fr`), so a tile's real width
 * changes only when a column comes or goes. A continuous slider would do nothing for most of its
 * travel and then jump; six steps each change something.
 *
 * **Each step is a width and a floor on columns.** The width decides on a desktop, where it holds
 * the tile's size steady as the window or the filter column changes. The floor decides on a
 * phone, where a bare width is four pixels from the wrong answer (§14b, "What a phone actually
 * broke") -- so a phone gets three, two or one across for certain, never by accident.
 *
 * **One size for both layouts.** Gallery is Grid at `GALLERY_SCALE` and one column fewer, so
 * choosing a size once is choosing it for both, and the default step is exactly what the two
 * layouts were before they could be sized: 190 two-across, and 320 one-across.
 */
export const TILE_STEPS = [
    { width: 130, minCols: 3 },
    { width: 160, minCols: 2 },
    { width: 190, minCols: 2 },
    { width: 240, minCols: 1 },
    { width: 300, minCols: 1 },
    // Gallery's 640 at the top: covers are made 640 wide, and past that they would be enlarged.
    { width: 380, minCols: 1 },
] as const;

export type TileStep = 0 | 1 | 2 | 3 | 4 | 5;

const STEP_CHOICES: readonly TileStep[] = [0, 1, 2, 3, 4, 5];

export const DEFAULT_TILE_STEP: TileStep = 2;

export const LARGEST_TILE_STEP: TileStep = 5;

/**
 * Gallery's tile against Grid's at the same step.
 *
 * Gallery is for watching the previews, and a grid-sized tile is too small to tell one clip from
 * another -- the mode would spend decoder slots and show nothing for them (§14).
 */
export const GALLERY_SCALE = 320 / 190;

export const snapTileStep = (value: number | string | null | undefined): TileStep =>
    snapChoice(value, STEP_CHOICES, DEFAULT_TILE_STEP);

/**
 * What a sized grid reads from (`SIZED_TRACKS`), as the custom properties on its own style.
 */
export const tileGridVars = (
    step: TileStep,
    gallery: boolean
): Record<"--tile-w" | "--tile-cols" | "--tile-gaps", string> => {
    const { width, minCols } = TILE_STEPS[step];
    const cols = gallery ? Math.max(1, minCols - 1) : minCols;

    return {
        "--tile-w": `${gallery ? Math.round(width * GALLERY_SCALE) : width}px`,
        "--tile-cols": String(cols),
        "--tile-gaps": `${(cols - 1) * GRID_GAP}px`,
    };
};
