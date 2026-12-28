"use client";

import type { LeapFrom } from "@/lib/useLeaps";

import classes from "./Find.module.scss";

/**
 * The frame a leap came from, for a moment as the match lands (§5e "Find and leap"): what the two
 * have in common is seen only with both in view.
 */
export const LeapCard: React.FC<{ from: LeapFrom | null }> = ({ from }) =>
    from && (
        <div className={classes.from} role="status">
            {from.pictureUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- a sprite tile, already sized
                <img src={from.pictureUrl} alt="The frame it was matched to" />
            )}
            <span className={classes.fromWords}>
                {from.by}
                {from.leftOut && ". Nobody is tagged there, so it could be anyone."}
            </span>
        </div>
    );
