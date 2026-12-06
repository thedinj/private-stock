"use client";

import classes from "./Stage.module.scss";

/**
 * The bar of a stage: the viewer's and the tasting's (§14b "One overlay").
 *
 * In the page it is furniture under the picture; `overlay` lays it over one that has the whole
 * screen. Marked `data-stage-controls`, so that taps on it are not read as taps on the picture.
 */
export const StageBar: React.FC<
    React.ComponentProps<"div"> & { overlay: boolean; hidden: boolean }
> = ({ overlay, hidden, className, ...rest }) => (
    <div
        {...rest}
        className={className ? `${classes.bar} ${className}` : classes.bar}
        data-stage-controls
        data-overlay={overlay || undefined}
        data-hidden={(overlay && hidden) || undefined}
    />
);
