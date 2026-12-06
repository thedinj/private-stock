"use client";

import classes from "./Stage.module.scss";

/** The ways out of a full screen, at its top right: the same place in every mode. */
export const StageCorner: React.FC<
    Omit<React.ComponentProps<"div">, "className"> & { hidden: boolean }
> = ({ hidden, ...rest }) => (
    <div
        {...rest}
        className={classes.corner}
        data-stage-controls
        data-hidden={hidden || undefined}
    />
);
