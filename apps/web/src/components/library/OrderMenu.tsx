"use client";

import { Box, Button, Menu, SegmentedControl, Text } from "@mantine/core";

import { sortHasDirection, type MediaSort, type SortDirection } from "@private-stock/core";

import { CheckGlyph } from "@/components/media/Glyph";
import { DIRECTION_LABELS, SORT_LABELS } from "@/lib/sortWords";

/**
 * The library's order, as one button in the working row (§14b "The library without its plate").
 *
 * It says both halves -- "Date added · Newest" -- and opens on both controls: the direction, in
 * words, over the fields. Not one list of every field each way round, which is what the two were
 * once merged into: choosing an order meant reading fourteen options to find the field.
 *
 * A phone has the same two controls spread out in its filter drawer.
 */
interface OrderMenuProps {
    sort: MediaSort;
    direction: SortDirection;
    options: { value: MediaSort; label: string }[];
    onSort: (sort: MediaSort) => void;
    onDirection: (direction: SortDirection) => void;
    /** Why the order is not the viewer's to choose just now; said in place of the choices. */
    fixed?: string | null;
    className?: string;
}

export const OrderMenu: React.FC<OrderMenuProps> = ({
    sort,
    direction,
    options,
    onSort,
    onDirection,
    fixed = null,
    className,
}) => {
    const [ascending, descending] = DIRECTION_LABELS[sort];
    const says = sortHasDirection(sort)
        ? `${SORT_LABELS[sort]} · ${direction === "asc" ? ascending : descending}`
        : SORT_LABELS[sort];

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
                        {sortHasDirection(sort) && (
                            <Box p={4} pb="xs">
                                <SegmentedControl
                                    fullWidth
                                    value={direction}
                                    onChange={(value) => onDirection(value as SortDirection)}
                                    data={[
                                        { value: "asc", label: ascending },
                                        { value: "desc", label: descending },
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
                                rightSection={
                                    option.value === sort ? <CheckGlyph size={14} /> : null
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
