"use client";

import { Group, SegmentedControl } from "@mantine/core";

import { GalleryGlyph, GridGlyph } from "@/components/media/Glyph";

import { TOUCH_SEGMENTS } from "@/lib/touchSegments";

import classes from "./LayoutSwitch.module.scss";

/**
 * Grid or gallery, for any page that lays items out in tiles (§14b).
 *
 * One component so the library and a playlist offer the same switch: the same icons, the same
 * words, the same height. Icon and word on a desktop; the icon alone on a phone, where the
 * header row has no room for both and the word is the tooltip.
 *
 * **The gallery is called Previews here** (2026-12-11), because that is the difference now:
 * its tiles are Grid's size and its previews play. The value stays `gallery` everywhere else.
 * Its icon lights its tiles in turn while the pointer is over it, and holds still otherwise.
 */
interface LayoutSwitchProps {
    value: "grid" | "gallery";
    onChange: (value: "grid" | "gallery") => void;
    /** A phone: icons only, at a thumb's height. */
    touch?: boolean;
    /** Inside a popover: words, the width of it, and a thumb's height. */
    stacked?: boolean;
}

const TOUCH_HEIGHT = "2.75rem";

export const LayoutSwitch: React.FC<LayoutSwitchProps> = ({
    value,
    onChange,
    touch = false,
    stacked = false,
}) => (
    <SegmentedControl
        value={value}
        onChange={(next) => onChange(next === "gallery" ? "gallery" : "grid")}
        data={[
            {
                value: "grid",
                label: (
                    <Group gap={6} wrap="nowrap" title="Grid">
                        <GridGlyph />
                        {touch ? null : "Grid"}
                    </Group>
                ),
            },
            {
                value: "gallery",
                label: (
                    <Group gap={6} wrap="nowrap" title="Previews">
                        <GalleryGlyph />
                        {touch ? null : "Previews"}
                    </Group>
                ),
            },
        ]}
        fullWidth={stacked}
        aria-label="Layout"
        classNames={{ label: classes.label }}
        styles={stacked ? TOUCH_SEGMENTS : touch ? { root: { height: TOUCH_HEIGHT } } : undefined}
    />
);
