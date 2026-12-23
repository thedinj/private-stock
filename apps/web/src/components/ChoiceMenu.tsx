"use client";

import { Button, Menu } from "@mantine/core";

import { CheckGlyph } from "@/components/media/Glyph";

/**
 * One choice of a few as a menu, for a working row with no room to spread them out: the
 * library's shelves and a Tags page's views in a narrow window.
 */

interface ChoiceMenuProps<T extends string> {
    value: T;
    options: { value: T; label: string }[];
    onChange: (value: T) => void;
    /** What is being chosen, where the choice's own name does not say. */
    label?: string;
}

export const ChoiceMenu = <T extends string>({
    value,
    options,
    onChange,
    label,
}: ChoiceMenuProps<T>) => {
    const chosen = options.find((option) => option.value === value)?.label;

    return (
        <Menu position="bottom-start" withinPortal>
            <Menu.Target>
                <Button
                    variant="subtle"
                    color="gray"
                    px="xs"
                    rightSection={<span aria-hidden>▾</span>}
                    aria-label={label ? `${label}: ${chosen}` : undefined}
                >
                    {chosen}
                </Button>
            </Menu.Target>
            <Menu.Dropdown>
                {options.map((option) => (
                    <Menu.Item
                        key={option.value}
                        onClick={() => onChange(option.value)}
                        aria-current={option.value === value || undefined}
                        data-here={option.value === value || undefined}
                        leftSection={option.value === value ? <CheckGlyph size={16} /> : <></>}
                    >
                        {option.label}
                    </Menu.Item>
                ))}
            </Menu.Dropdown>
        </Menu>
    );
};
