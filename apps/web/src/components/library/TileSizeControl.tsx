"use client";

import { ActionIcon, Box, Group, Popover, SegmentedControl, Slider, Stack } from "@mantine/core";

import { DoubleWidthGlyph, EvenGlyph, TileSizeGlyph, WallGlyph } from "@/components/media/Glyph";
import { snapArrangement, type Arrangement } from "@/lib/arrangement";
import { LARGEST_TILE_STEP, snapTileStep, type TileStep } from "@/lib/tileSize";
import { TOUCH_SEGMENTS } from "@/lib/touchSegments";

/**
 * How big the tiles are and how they are shaped, beside Grid/Gallery (§14b, "Tile size" and
 * "Arrangements").
 *
 * Beside the layout switch because it is the same kind of choice -- how to look at this set, not
 * which set -- and one size serves both layouts. A slider of eight notches on a desktop. On a phone,
 * whose header has room for Play and the switch and nothing else, a thumb-sized button that opens
 * the same slider over the grid, so each notch can be watched taking effect.
 */
interface TileSizeControlProps {
    value: TileStep;
    onChange: (value: TileStep) => void;
    arrangement: Arrangement;
    onArrange: (value: Arrangement) => void;
    /** A phone: behind a 44px button. */
    touch?: boolean;
}

const CHOICES = [
    { value: "even", name: "Even", glyph: <EvenGlyph /> },
    { value: "wide", name: "Double-width", glyph: <DoubleWidthGlyph /> },
    { value: "wall", name: "Wall", glyph: <WallGlyph /> },
];

const TOUCH_HEIGHT = "2.75rem";

export const TileSizeControl: React.FC<TileSizeControlProps> = ({
    value,
    onChange,
    arrangement,
    onArrange,
    touch = false,
}) => {
    const slider = (size: "sm" | "lg", width: number | string) => (
        <Slider
            value={value}
            onChange={(next) => onChange(snapTileStep(next))}
            min={0}
            max={LARGEST_TILE_STEP}
            step={1}
            label={null}
            size={size}
            thumbSize={size === "lg" ? 24 : undefined}
            color="brass"
            w={width}
            aria-label="Tile size"
        />
    );

    // Icons on a desktop, named by their tooltips; words on a phone, which has none.
    const switcher = (
        <SegmentedControl
            value={arrangement}
            onChange={(next) => onArrange(snapArrangement(next))}
            data={CHOICES.map(({ value: choice, name, glyph }) => ({
                value: choice,
                label: touch ? (
                    name
                ) : (
                    <Box title={name} aria-label={name} role="img" style={{ display: "flex" }}>
                        {glyph}
                    </Box>
                ),
            }))}
            fullWidth={touch}
            aria-label="Arrangement"
            styles={touch ? TOUCH_SEGMENTS : undefined}
        />
    );

    if (touch) {
        return (
            <Popover position="bottom-end" withArrow shadow="md" width={300}>
                <Popover.Target>
                    <ActionIcon
                        variant="default"
                        size={TOUCH_HEIGHT}
                        aria-label="Tile size and arrangement"
                        title="Tile size and arrangement"
                    >
                        <TileSizeGlyph size={18} />
                    </ActionIcon>
                </Popover.Target>
                <Popover.Dropdown py="md">
                    <Stack gap="md">
                        {switcher}
                        {slider("lg", "100%")}
                    </Stack>
                </Popover.Dropdown>
            </Popover>
        );
    }

    return (
        <Group gap="xs" wrap="nowrap">
            <Group gap={6} wrap="nowrap" title="Tile size" c="dimmed">
                <TileSizeGlyph size={14} />
                {slider("sm", 110)}
            </Group>
            {switcher}
        </Group>
    );
};
