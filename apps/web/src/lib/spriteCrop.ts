import type { CSSProperties } from "react";

import type { Clip } from "@private-stock/core";

type SpriteRect = NonNullable<Clip["thumbRect"]>;

/**
 * The largest rectangle of `aspect` (width / height) in a sprite tile -- at its centre, or as far down
 * the spare height as `focusY` says -- as a
 * rectangle of the same sheet -- what `background-size: cover` would show, done on the crop.
 *
 * For a box of a fixed shape: a frame of any shape -- a 16:9 film, a 9:16 phone video -- fills it
 * without stretching, where cropping the whole tile into the box squashed every upright frame
 * flat, and taking the tile's own shape made one upright clip three rows tall on a wall of wide
 * ones.
 */
export const centreCrop = (rect: SpriteRect, aspect: number, focusY = 0.5): SpriteRect => {
    const width = Math.min(rect.width, rect.height * aspect);
    const height = width / aspect;

    return {
        ...rect,
        x: rect.x + (rect.width - width) / 2,
        y: rect.y + (rect.height - height) * focusY,
        width,
        height,
    };
};

/**
 * Whether a frame of this shape (width / height) may fill a box by trimming its edges, or must be
 * shown whole (§14b "Skimming a gallery tile").
 *
 * In a 16:9 box, from 4:3 to 2.4:1; in any other, the same distance either side. Both ends lose a quarter of one side -- 4:3 a strip top and bottom, a scope
 * film a strip either side -- which is edge, not subject. A square loses 44% and a 9:16 phone video
 * 68%, which is most of what it shows, so those are drawn whole.
 */
export const fillsBox = (aspect: number, box: number): boolean =>
    // A hair under three quarters: a 9:16 sheet tile is rounded to whole pixels, and lands just
    // under the bound in Double-width's 3:4 box.
    aspect >= box * 0.745 && aspect <= box * 1.351;

/** The square at the centre of a sprite tile, for a square box: a look's matching frame (§5e). */
export const centreSquare = (rect: SpriteRect): SpriteRect => centreCrop(rect, 1);

/**
 * The style that shows `rect` of a sprite sheet filling its box (§14d).
 *
 * **The box must be the rectangle's shape**, or the picture stretches: crop to the box first with
 * `centreCrop` (or `centreSquare`).
 *
 * **In percentages, so it scales with whatever box it is given.** A card in a fluid grid has no
 * width until it is laid out; a crop in pixels would need that width in advance, which is the
 * one thing a grid does not tell you. `background-size` blows the whole sheet up in proportion
 * and `background-position` keeps the rectangle in frame, both relative to the box. The pixel
 * rectangle the server computed still decides *which* part of the sheet; only the units change.
 *
 * `background-position` in percent places the *image* within the *box* — 100% means their right
 * edges meet — so the travel is the sheet minus the rectangle. A sheet no wider than it has none,
 * and dividing by it would put the crop nowhere.
 */
export const spriteCropStyle = (url: string, rect: SpriteRect): CSSProperties => {
    const travelX = rect.sheetWidth - rect.width;
    const travelY = rect.sheetHeight - rect.height;

    return {
        backgroundImage: `url(${url})`,
        backgroundRepeat: "no-repeat",
        backgroundSize: `${(rect.sheetWidth / rect.width) * 100}% ${
            (rect.sheetHeight / rect.height) * 100
        }%`,
        backgroundPosition: `${travelX > 0 ? (rect.x / travelX) * 100 : 0}% ${
            travelY > 0 ? (rect.y / travelY) * 100 : 0
        }%`,
    };
};
