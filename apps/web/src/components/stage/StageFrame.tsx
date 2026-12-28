"use client";

import { useRef } from "react";
import { Box } from "@mantine/core";
import { useMergedRef } from "@mantine/hooks";

import { StageFlash, type StageFlashMessage } from "@/components/media/StageFlash";
import { useSpillLight } from "@/lib/useSpillLight";
import { useStudyRoom } from "@/lib/useStudyRoom";

import classes from "@/components/media/PlayerStage.module.scss";

/**
 * Where a picture stands on a page of its own (§14b "One player"): the item's, a clip's, a reel's.
 *
 * It brings the room with it. The library is the cellar and this is the study next door, so the
 * shell dims for as long as one is mounted, the light the frame throws is sampled from whatever is
 * playing in it, and the word that something was done is said over it (`StageFlash`). A page that
 * mounts a player gets all of that or none, which is what a clip and a reel had.
 *
 * First on its page, it stands straight under the header, and takes the height the window leaves
 * once the bar and the name under it are counted (`--ps-stage-height`).
 */
export const StageFrame: React.FC<{
    flash?: StageFlashMessage | null;
    /** The item's picture is standing in for it, lit at the edge as the pressed tile was. */
    opening?: boolean;
    /** Something else said over the picture for a moment. */
    over?: React.ReactNode;
    ref?: React.Ref<HTMLDivElement>;
    children: React.ReactNode;
}> = ({ flash = null, opening = false, over, ref, children }) => {
    const stageRef = useRef<HTMLDivElement>(null);
    const attach = useMergedRef(stageRef, ref);

    useStudyRoom();
    useSpillLight(stageRef);

    return (
        <Box className={classes.stage} ref={attach}>
            {/* The morph's other end: a tile's frame grows into this box (§14, "Motion"). */}
            <Box className={classes.frame} data-morph-stage data-opening={opening || undefined}>
                {children}
            </Box>

            <StageFlash message={flash} />
            {over}
        </Box>
    );
};
