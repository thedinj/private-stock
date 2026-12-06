"use client";

import { ActionIcon, Tooltip } from "@mantine/core";

import { ViewerKeyTip } from "@/components/KeyTip";
import type { ViewerAction } from "@/lib/viewerKeys";
import { TOUCH_TARGET } from "@/theme";

import classes from "./Stage.module.scss";

/** One control over a picture: a finger's size, its tooltip naming its key from the one table. */
export const StageButton: React.FC<{
    label: string;
    /** Whose key the tooltip names. */
    action?: ViewerAction;
    active?: boolean;
    disabled?: boolean;
    onClick: () => void;
    /** Which item this opens, so resting on it warms that item (`useItemWarming`). */
    warms?: string | null;
    children: React.ReactNode;
}> = ({ label, action, active = false, disabled = false, onClick, warms, children }) => {
    const button = (
        <ActionIcon
            variant={active ? "light" : "subtle"}
            color="brass"
            size={TOUCH_TARGET}
            className={classes.button}
            aria-label={label}
            data-warm-item={warms ?? undefined}
            disabled={disabled}
            onClick={onClick}
        >
            {children}
        </ActionIcon>
    );

    return action ? (
        <ViewerKeyTip action={action} label={label}>
            {button}
        </ViewerKeyTip>
    ) : (
        <Tooltip label={label} openDelay={400} withArrow>
            {button}
        </Tooltip>
    );
};
