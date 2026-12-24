"use client";

import { Anchor, Badge, Group } from "@mantine/core";

import { CloseGlyph } from "@/components/media/Glyph";

import classes from "./ActiveFilterBar.module.scss";

/**
 * The filters in force, each a chip that removes itself: the library's (`ActiveFilterBar`) and
 * the Tags pages'. Nothing at all when there are none.
 */

interface FilterChipsProps {
    filters: { id: string; label: string; content?: React.ReactNode; onRemove: () => void }[];
    onClearAll: () => void;
    /** A control about the chips, after them: where the library's search looks. */
    beside?: React.ReactNode;
}

export const FilterChips: React.FC<FilterChipsProps> = ({ filters, onClearAll, beside }) => {
    if (filters.length === 0) {
        return null;
    }

    return (
        <Group gap={6} wrap="wrap">
            {filters.map((filter) => (
                <Badge
                    key={filter.id}
                    component="button"
                    type="button"
                    size="sm"
                    variant="light"
                    color="brass"
                    className={classes.chip}
                    style={{ cursor: "pointer", textTransform: "none" }}
                    rightSection={<CloseGlyph size={10} />}
                    onClick={filter.onRemove}
                    // The label already says what it is; the title says what clicking does,
                    // because a × on a badge is not universally read as "remove this one".
                    title={`Remove ${filter.label}`}
                >
                    {filter.content ?? filter.label}
                </Badge>
            ))}

            {beside}

            {/* Offered only once there are several. With one chip on screen the × beside it
                is already the shortest way to clear everything, and a second control saying
                so would be noise. */}
            {filters.length > 1 && (
                <Anchor
                    component="button"
                    type="button"
                    size="xs"
                    c="dimmed"
                    underline="never"
                    onClick={onClearAll}
                >
                    clear all
                </Anchor>
            )}
        </Group>
    );
};
