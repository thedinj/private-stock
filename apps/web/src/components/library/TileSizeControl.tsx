"use client";

import { ActionIcon, Group, Popover, Slider } from "@mantine/core";

import { TileSizeGlyph } from "@/components/media/Glyph";
import { LARGEST_TILE_STEP, snapTileStep, type TileStep } from "@/lib/tileSize";

/**
 * How big the tiles are, beside Grid/Gallery (§14b, "Tile size").
 *
 * Beside the layout switch because it is the same kind of choice -- how to look at this set, not
 * which set -- and one size serves both layouts. A slider of six notches on a desktop. On a phone,
 * whose header has room for Play and the switch and nothing else, a thumb-sized button that opens
 * the same slider over the grid, so each notch can be watched taking effect.
 */
interface TileSizeControlProps {
    value: TileStep;
    onChange: (value: TileStep) => void;
    /** A phone: behind a 44px button. */
    touch?: boolean;
}

const TOUCH_HEIGHT = "2.75rem";

export const TileSizeControl: React.FC<TileSizeControlProps> = ({
    value,
    onChange,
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

    if (touch) {
        return (
            <Popover position="bottom-end" withArrow shadow="md" width={240}>
                <Popover.Target>
                    <ActionIcon
                        variant="default"
                        size={TOUCH_HEIGHT}
                        aria-label="Tile size"
                        title="Tile size"
                    >
                        <TileSizeGlyph size={18} />
                    </ActionIcon>
                </Popover.Target>
                <Popover.Dropdown py="md">{slider("lg", "100%")}</Popover.Dropdown>
            </Popover>
        );
    }

    return (
        <Group gap={6} wrap="nowrap" title="Tile size" c="dimmed">
            <TileSizeGlyph size={14} />
            {slider("sm", 110)}
        </Group>
    );
};
