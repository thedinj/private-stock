"use client";

import { Box } from "@mantine/core";

import type { ScrubFrame } from "@/lib/useTileScrub";
import { centreCrop, fillsBox, spriteCropStyle } from "@/lib/spriteCrop";

import classes from "./SkimFrame.module.scss";

/**
 * A skimmed frame in a gallery tile (§14b "Skimming a gallery tile").
 *
 * A frame near the tile's shape fills it, trimmed a little at the edges as the cover is: 4:3 loses
 * a sliver top and bottom, a scope film a sliver either side, and nothing is missed. An upright or
 * square frame would lose most of itself that way -- a 9:16 phone video kept only its middle third
 * -- so it is shown whole, full height in the middle, over the same frame enlarged and blurred to
 * fill the sides. Skimming only: the cover and the preview keep their crop, so the grid is not
 * restyled by a hover.
 */

interface SkimFrameProps {
    frame: ScrubFrame;
    /** The tile's picture box, width over height. */
    box: number;
}

export const SkimFrame: React.FC<SkimFrameProps> = ({ frame, box }) => {
    const { cue, sheetWidth, sheetHeight } = frame;
    const rect = {
        x: cue.x,
        y: cue.y,
        width: cue.width,
        height: cue.height,
        sheetWidth,
        sheetHeight,
    };
    const aspect = cue.width / cue.height;
    const filled = (
        <Box className={classes.fill} style={spriteCropStyle(cue.url, centreCrop(rect, box))} />
    );

    // Clipped here: the backdrop is enlarged past the tile, and the tile's picture box does not
    // clip, so the blur would otherwise spill over the caption.
    if (fillsBox(aspect, box)) {
        return <Box className={classes.frame}>{filled}</Box>;
    }

    return (
        <Box className={classes.frame}>
            <Box
                className={classes.backdrop}
                style={spriteCropStyle(cue.url, centreCrop(rect, box))}
            />
            <Box
                className={aspect < box ? classes.upright : classes.wide}
                style={{
                    ...spriteCropStyle(cue.url, rect),
                    aspectRatio: `${cue.width} / ${cue.height}`,
                }}
            />
        </Box>
    );
};
