"use client";

import { Badge, Group } from "@mantine/core";

import { SectionLabel } from "@/components/media/SectionLabel";

/**
 * A section's name, and how many of its filters are on.
 *
 * The count is what a collapsed-by-default panel owes the reader. Every measurement row says
 * its own value, but they are eight rows in a scrolling column -- the badge answers "is
 * anything on down there" without a scroll, which is the question the panel got worse at the
 * moment it grew (§14e).
 */
export const SectionHeading: React.FC<{ label: string; count: number }> = ({ label, count }) => (
    <Group gap={6} align="center">
        {/* The house label for a group inside a panel, as the viewer's strips use (§14). */}
        <SectionLabel>{label}</SectionLabel>
        {count > 0 && (
            <Badge size="xs" circle variant="light" color="brass">
                {count}
            </Badge>
        )}
    </Group>
);
