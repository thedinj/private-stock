"use client";

import { ActionIcon, Tooltip } from "@mantine/core";

import { ViewerKeyTip } from "@/components/KeyTip";
import type { ViewerAction } from "@/lib/viewerKeys";
import { TOUCH_TARGET } from "@/theme";

import classes from "./Stage.module.scss";

/** One control of a stage: its tooltip naming its key from the one table (§14 "Hotkeys"). */
export const StageButton: React.FC<{
    label: string;
    /** Whose key the tooltip names. */
    action?: ViewerAction;
    active?: boolean;
    disabled?: boolean;
    busy?: boolean;
    /** Brass unless it is standing by, or the last press of it failed. */
    tone?: "brass" | "gray" | "oxblood";
    /** A finger's, unless the bar is in the page under a mouse. */
    size?: number;
    /** The remote's play button: filled and round, to find from a sofa. */
    prominent?: boolean;
    /** On a ground of its own, as the remote's steps are. */
    grounded?: boolean;
    onClick: () => void;
    /** As wide as a word needs. */
    wide?: boolean;
    /** Which item this opens, so resting on it warms that item (`useItemWarming`). */
    warms?: string | null;
    children: React.ReactNode;
}> = ({
    label,
    action,
    active = false,
    disabled = false,
    busy = false,
    tone = "brass",
    size = TOUCH_TARGET,
    prominent = false,
    grounded = false,
    wide = false,
    onClick,
    warms,
    children,
}) => {
    const button = (
        <ActionIcon
            variant={prominent ? "filled" : active ? "light" : "subtle"}
            color={tone}
            size={size}
            w={wide ? "auto" : undefined}
            px={wide ? 6 : undefined}
            radius={prominent ? "xl" : undefined}
            className={grounded ? `${classes.button} ${classes.grounded}` : classes.button}
            aria-label={label}
            data-warm-item={warms ?? undefined}
            disabled={disabled}
            loading={busy}
            onClick={onClick}
        >
            {children}
        </ActionIcon>
    );

    if (action) {
        return (
            <ViewerKeyTip action={action} label={label}>
                {button}
            </ViewerKeyTip>
        );
    }

    return (
        <Tooltip label={label} openDelay={400} withArrow>
            {/* A disabled button hears no pointer, and one that is off has to say why. */}
            {disabled ? <span className={classes.why}>{button}</span> : button}
        </Tooltip>
    );
};
