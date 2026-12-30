/**
 * How big a contact sheet's frames are drawn, chosen by the viewer (§14, "The contact sheet").
 *
 * The slider's notches are columns, so each one changes the picture. What is remembered is the
 * width a notch came to, not its number: the same choice then holds in a narrow tray and across
 * the page while casting, where the same number of columns would be a different size.
 */

/** Between frames, both ways. */
export const FRAME_GAP = 4;

/** Six across the tray beside the picture, four across a phone. */
const SMALLEST_PX = 74;

/** Two across either. Sprite tiles are 200px wide, and past this the enlarging shows. */
const LARGEST_PX = 245;

/** Nothing chosen: each sheet at its own usual size. */
export const USUAL_FRAME_WIDTH = 0;

/** What storage holds, as a width that can be drawn, or the usual one. */
export const snapFrameWidth = (value: string | null): number => {
    const parsed = Number(value);

    return Number.isFinite(parsed) && parsed > 0
        ? Math.min(Math.max(parsed, SMALLEST_PX), LARGEST_PX)
        : USUAL_FRAME_WIDTH;
};

/** The width of each of `columns` frames filling a grid. */
export const frameWidthAt = (gridWidth: number, columns: number): number =>
    (gridWidth - FRAME_GAP * (columns - 1)) / columns;

export interface FrameColumns {
    columns: number;
    /** The fewest and the most the slider offers at this width. */
    fewest: number;
    most: number;
}

/**
 * How many frames go across. `usualMinPx` is the narrowest a frame is drawn until somebody
 * chooses, and `chosenPx` the width they chose.
 */
export const frameColumns = (
    gridWidth: number,
    usualMinPx: number,
    chosenPx: number
): FrameColumns => {
    const across = (width: number) => (gridWidth + FRAME_GAP) / (width + FRAME_GAP);
    const fewest = Math.max(1, Math.ceil(across(LARGEST_PX)));
    const most = Math.max(fewest, Math.floor(across(SMALLEST_PX)));
    // Rounded, not floored: a width saved from this very grid has to come back as its own notch.
    const wanted =
        chosenPx === USUAL_FRAME_WIDTH
            ? Math.floor(across(usualMinPx))
            : Math.round(across(chosenPx));

    return { columns: Math.min(Math.max(wanted, fewest), most), fewest, most };
};
