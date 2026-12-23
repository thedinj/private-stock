"use client";

import { ActionIcon, Box, Group, Popover, SegmentedControl, Slider, Stack } from "@mantine/core";

import { DoubleWidthGlyph, EvenGlyph, TileSizeGlyph, WallGlyph } from "@/components/media/Glyph";
import { snapArrangement, type Arrangement } from "@/lib/arrangement";
import { LARGEST_TILE_STEP, snapTileStep, type TileStep } from "@/lib/tileSize";
import { TOUCH_SEGMENTS } from "@/lib/touchSegments";
import { MENU_POPOVER } from "@/theme";

/**
 * How big the tiles are and how they are shaped, beside Grid/Gallery on a playlist (§14b,
 * "Tile size" and "Arrangements"). The library has the same two choices behind `ViewMenu`.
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

type TileShapeProps = Omit<TileSizeControlProps, "touch">;

const SizeSlider: React.FC<
    Pick<TileShapeProps, "value" | "onChange"> & { size: "sm" | "lg"; width: number | string }
> = ({ value, onChange, size, width }) => (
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

/** Icons in a toolbar, named by their tooltips; words in a popover, which has the room. */
const ArrangementSwitch: React.FC<
    Pick<TileShapeProps, "arrangement" | "onArrange"> & { words: boolean }
> = ({ arrangement, onArrange, words }) => (
    <SegmentedControl
        value={arrangement}
        onChange={(next) => onArrange(snapArrangement(next))}
        data={CHOICES.map(({ value: choice, name, glyph }) => ({
            value: choice,
            label: words ? (
                name
            ) : (
                <Box title={name} aria-label={name} role="img" style={{ display: "flex" }}>
                    {glyph}
                </Box>
            ),
        }))}
        fullWidth={words}
        aria-label="Arrangement"
        styles={words ? TOUCH_SEGMENTS : undefined}
    />
);

/** Both choices as a popover holds them: here on a phone, and the library's `ViewMenu`. */
export const TileShapeFields: React.FC<TileShapeProps> = ({
    value,
    onChange,
    arrangement,
    onArrange,
}) => (
    <Stack gap="md">
        <ArrangementSwitch arrangement={arrangement} onArrange={onArrange} words />
        <SizeSlider value={value} onChange={onChange} size="lg" width="100%" />
    </Stack>
);

export const TileSizeControl: React.FC<TileSizeControlProps> = ({ touch = false, ...shape }) =>
    touch ? (
        <Popover {...MENU_POPOVER} position="bottom-end" width={300}>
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
                <TileShapeFields {...shape} />
            </Popover.Dropdown>
        </Popover>
    ) : (
        <Group gap="xs" wrap="nowrap">
            <Group gap={6} wrap="nowrap" title="Tile size" c="dimmed">
                <TileSizeGlyph size={14} />
                <SizeSlider value={shape.value} onChange={shape.onChange} size="sm" width={110} />
            </Group>
            <ArrangementSwitch
                arrangement={shape.arrangement}
                onArrange={shape.onArrange}
                words={false}
            />
        </Group>
    );
