"use client";

import { Box, Button, Menu, SegmentedControl, Text } from "@mantine/core";

import type { SortDirection } from "@private-stock/core";

import { CheckGlyph } from "@/components/media/Glyph";

/**
 * The order as one button in a working row: the library's (§14b "The library without its plate")
 * and the Tags pages'.
 *
 * It says both halves -- "Date added · Newest" -- and opens on both controls: the direction, in
 * words, over the fields. Not one list of every field each way round, which is what the two were
 * once merged into: choosing an order meant reading fourteen options to find the field.
 *
 * A phone has the same two controls spread out in its filter drawer.
 */
interface OrderMenuProps<T extends string> {
    sort: T;
    /** The order's name, given apart from the options: one forced on the page may not be offered. */
    label: string;
    /** The two directions in words, ascending first; absent for an order that has none. */
    directions?: readonly [string, string];
    direction: SortDirection;
    options: { value: T; label: string }[];
    onSort: (sort: T) => void;
    onDirection: (direction: SortDirection) => void;
    /** Why the order is not the viewer's to choose just now; said in place of the choices. */
    fixed?: string | null;
    className?: string;
}

export const OrderMenu = <T extends string>({
    sort,
    label,
    directions,
    direction,
    options,
    onSort,
    onDirection,
    fixed = null,
    className,
}: OrderMenuProps<T>) => {
    const says = directions
        ? `${label} · ${direction === "asc" ? directions[0] : directions[1]}`
        : label;

    return (
        <Menu position="bottom-start" withinPortal>
            <Menu.Target>
                <Button
                    variant="subtle"
                    color="gray"
                    px="xs"
                    className={className}
                    rightSection={<span aria-hidden>▾</span>}
                    aria-label={`Order: ${says}`}
                >
                    {says}
                </Button>
            </Menu.Target>
            <Menu.Dropdown>
                {fixed ? (
                    <Text size="sm" c="dimmed" p="xs" maw={260}>
                        {fixed}
                    </Text>
                ) : (
                    <>
                        {/* Absent when there is no second direction to offer: a permutation read
                            backwards is just another permutation. */}
                        {directions && (
                            <Box p={4} pb="xs">
                                <SegmentedControl
                                    fullWidth
                                    value={direction}
                                    onChange={(value) => onDirection(value as SortDirection)}
                                    data={[
                                        { value: "asc", label: directions[0] },
                                        { value: "desc", label: directions[1] },
                                    ]}
                                    aria-label="Direction"
                                />
                            </Box>
                        )}
                        {options.map((option) => (
                            <Menu.Item
                                key={option.value}
                                onClick={() => onSort(option.value)}
                                aria-current={option.value === sort || undefined}
                                data-here={option.value === sort || undefined}
                                leftSection={
                                    option.value === sort ? <CheckGlyph size={16} /> : <></>
                                }
                            >
                                {option.label}
                            </Menu.Item>
                        ))}
                    </>
                )}
            </Menu.Dropdown>
        </Menu>
    );
};
