"use client";

import { Button, Popover, Stack } from "@mantine/core";

import { LayoutSwitch } from "@/components/library/LayoutSwitch";
import { TileShapeFields } from "@/components/library/TileSizeControl";
import type { Arrangement } from "@/lib/arrangement";
import type { TileStep } from "@/lib/tileSize";
import { MENU_POPOVER } from "@/theme";

/**
 * How the library's tiles are drawn, behind one button (§14b "The library without its plate"):
 * their arrangement and size, and Grid or Previews where the working row has no room for it.
 *
 * Opens over the grid, so each notch can be watched taking effect.
 */
interface ViewMenuProps {
    tileStep: TileStep;
    onTileStep: (value: TileStep) => void;
    arrangement: Arrangement;
    onArrange: (value: Arrangement) => void;
    /** Grid or Previews, when it is offered here; absent when it is in the row, or is no choice. */
    layout?: { value: "grid" | "gallery"; onChange: (value: "grid" | "gallery") => void };
    height?: string;
}

export const ViewMenu: React.FC<ViewMenuProps> = ({
    tileStep,
    onTileStep,
    arrangement,
    onArrange,
    layout,
    height,
}) => (
    // The focus goes in with it: a popover hears Escape only from inside itself.
    <Popover {...MENU_POPOVER} position="bottom-end" width={300} trapFocus returnFocus>
        <Popover.Target>
            <Button variant="default" h={height} px="sm" title="Tile size and arrangement">
                View
            </Button>
        </Popover.Target>
        <Popover.Dropdown py="md">
            <Stack gap="md">
                {layout && <LayoutSwitch {...layout} stacked />}
                <TileShapeFields
                    value={tileStep}
                    onChange={onTileStep}
                    arrangement={arrangement}
                    onArrange={onArrange}
                />
            </Stack>
        </Popover.Dropdown>
    </Popover>
);
