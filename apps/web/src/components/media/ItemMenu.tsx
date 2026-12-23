"use client";

import { ActionIcon, Button, Menu } from "@mantine/core";

import { TOUCH_TARGET } from "@/theme";

export interface ItemMenuEntry {
    label: string;
    glyph: React.ReactNode;
    onClick: () => void;
    /** What it does, a little more fully. */
    title?: string;
    danger?: boolean;
    keys?: React.ReactNode;
}

/**
 * Several of the item's actions behind one button (§14b "The viewer's layout"): Find, and the
 * rest. Nothing at all when none of them is on offer -- a room that does not embed has nothing to
 * find with, and a menu that opens empty is a control that cannot work.
 */
export const ItemMenu: React.FC<{
    label: string;
    glyph: React.ReactNode;
    entries: readonly (ItemMenuEntry | false)[];
    narrow: boolean;
    /** The glyph alone at every width. */
    iconOnly?: boolean;
    busy?: boolean;
}> = ({ label, glyph, entries, narrow, iconOnly = false, busy = false }) => {
    const offered = entries.filter((entry) => entry !== false);

    if (offered.length === 0) return null;

    return (
        <Menu position="bottom-end" withinPortal shadow="md">
            <Menu.Target>
                {narrow || iconOnly ? (
                    <ActionIcon
                        variant="subtle"
                        color="gray"
                        size={narrow ? TOUCH_TARGET : "input-sm"}
                        aria-label={label}
                        title={label}
                        loading={busy}
                    >
                        {glyph}
                    </ActionIcon>
                ) : (
                    <Button
                        variant="default"
                        leftSection={glyph}
                        rightSection={<span aria-hidden>▾</span>}
                        loading={busy}
                    >
                        {label}
                    </Button>
                )}
            </Menu.Target>
            <Menu.Dropdown>
                {offered.map((entry) => (
                    <Menu.Item
                        key={entry.label}
                        mih={narrow ? TOUCH_TARGET : undefined}
                        color={entry.danger ? "oxblood" : undefined}
                        leftSection={entry.glyph}
                        rightSection={entry.keys}
                        title={entry.title}
                        onClick={entry.onClick}
                    >
                        {entry.label}
                    </Menu.Item>
                ))}
            </Menu.Dropdown>
        </Menu>
    );
};
