"use client";

import { useState } from "react";
import { Anchor, Chip, Group, NumberInput, Text } from "@mantine/core";

import { FilterRow } from "@/components/library/FilterRow";
import { describeTagCount } from "@/lib/filterWords";

/**
 * How many tags of a facet an item carries (§14e "How many").
 *
 * `RangeFilter`'s shape -- bands first, typed numbers one click away -- but its own component,
 * because a count is a whole number with both ends inclusive, where every measurement there is
 * half-open: "2" has to mean two, not "from two to below three".
 *
 * The bands start at one. Nought is the None chip beside it, which can also be an alternative
 * ("♥ or nobody yet") where a count cannot; offering it twice would be two controls for one filter
 * that fight over which is on.
 */

interface CountBand {
    id: string;
    label: string;
    min: number;
    max: number | null;
}

const COUNT_BANDS: CountBand[] = [
    { id: "1", label: "1", min: 1, max: 1 },
    { id: "2", label: "2", min: 2, max: 2 },
    { id: "3", label: "3", min: 3, max: 3 },
    { id: "4+", label: "4+", min: 4, max: null },
];

interface TagCountFilterProps {
    kind: string;
    min: number | null;
    max: number | null;
    open: boolean;
    onToggle: () => void;
    onChange: (min: number | null, max: number | null) => void;
}

export const TagCountFilter: React.FC<TagCountFilterProps> = ({
    kind,
    min,
    max,
    open,
    onToggle,
    onChange,
}) => {
    const set = min !== null || max !== null;
    const active = COUNT_BANDS.find((band) => band.min === min && band.max === max) ?? null;
    // Open on arrival for a count no band names -- one from a link or a saved view.
    const [custom, setCustom] = useState(set && !active);

    return (
        <FilterRow
            label="How many"
            value={set ? describeTagCount(kind, min, max) : null}
            open={open}
            onToggle={onToggle}
        >
            <Group gap={6}>
                {COUNT_BANDS.map((band) => (
                    <Chip
                        key={band.id}
                        size="xs"
                        color="oak"
                        variant="outline"
                        checked={active?.id === band.id}
                        onChange={() =>
                            // The band already chosen clears, as the other rows' bands do.
                            active?.id === band.id
                                ? onChange(null, null)
                                : onChange(band.min, band.max)
                        }
                    >
                        {band.label}
                    </Chip>
                ))}
            </Group>

            <Group gap="md">
                <Anchor
                    component="button"
                    type="button"
                    size="xs"
                    c="dimmed"
                    underline="never"
                    onClick={() => setCustom((showing) => !showing)}
                >
                    {custom ? "presets" : "exact…"}
                </Anchor>

                {set && (
                    <Anchor
                        component="button"
                        type="button"
                        size="xs"
                        c="dimmed"
                        underline="never"
                        onClick={() => {
                            onChange(null, null);
                            setCustom(false);
                        }}
                    >
                        clear
                    </Anchor>
                )}
            </Group>

            {custom && (
                <Group gap="xs" wrap="nowrap">
                    <NumberInput
                        size="xs"
                        placeholder="from"
                        min={1}
                        max={999}
                        allowDecimal={false}
                        value={min ?? ""}
                        onChange={(value) =>
                            onChange(typeof value === "number" ? value : null, max)
                        }
                        style={{ flex: 1 }}
                    />
                    <Text size="xs" c="dimmed">
                        to
                    </Text>
                    <NumberInput
                        size="xs"
                        placeholder="to"
                        min={1}
                        max={999}
                        allowDecimal={false}
                        value={max ?? ""}
                        onChange={(value) =>
                            onChange(min, typeof value === "number" ? value : null)
                        }
                        style={{ flex: 1 }}
                    />
                </Group>
            )}

            <Text size="xs" c="dimmed">
                Both numbers count. For none at all, use the chip above.
            </Text>
        </FilterRow>
    );
};
