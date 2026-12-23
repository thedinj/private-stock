"use client";

import { Group } from "@mantine/core";

import classes from "@/components/media/PlayerStage.module.scss";

/**
 * The name of what is playing, under it, with what can be done about it on the same line (§14b).
 *
 * Clamped to two lines by the stylesheet; the whole name is the tooltip. On a phone the actions
 * take a line of their own: anything "beside" a heading at 412px is underneath it anyway.
 */
export const StageTitle: React.FC<{ title: string; children?: React.ReactNode }> = ({
    title,
    children,
}) => (
    <Group justify="space-between" align="center" wrap="wrap" gap="md">
        <h1 className={classes.title} title={title}>
            {title}
        </h1>
        {children}
    </Group>
);
