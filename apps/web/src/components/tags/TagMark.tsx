"use client";

import { HeartGlyph } from "@/components/media/Glyph";
import { useHonoredTags } from "@/lib/api/tags";

/**
 * A tag's heart where it only says so -- beside a name in a chart, on a picture's edge -- crowned
 * when the tag is honored (§6 "Honors"). Nothing at all for a tag with no heart. `TagHeart` is the
 * one that can be pressed.
 */
export const TagMark: React.FC<{ tagId: string; favorite: boolean; size?: number }> = ({
    tagId,
    favorite,
    size = 12,
}) => {
    const honored = useHonoredTags().has(tagId);

    if (!favorite && !honored) return null;

    return (
        <span
            role="img"
            aria-label={honored ? "Honoured" : "A favourite"}
            style={{
                display: "inline-block",
                lineHeight: 0,
                verticalAlign: "-0.1em",
                color: "var(--mantine-color-oxblood-5)",
            }}
        >
            <HeartGlyph size={size} mark={honored ? "honored" : "favorite"} />
        </span>
    );
};

/**
 * The crowned heart inside a chart's own SVG, centred on a point: what an honored tag's dot is.
 * `plate` sets it on a disc of the card's colour, for where it lies over another mark. Says
 * nothing to a screen reader; the mark it is part of carries the words.
 */
export const HonoredPoint: React.FC<{ x: number; y: number; size: number; plate?: boolean }> = ({
    x,
    y,
    size,
    plate = false,
}) => (
    <g
        transform={`translate(${x} ${y})`}
        style={{ color: "var(--mantine-color-oxblood-5)", pointerEvents: "none" }}
    >
        {plate && <circle r={size / 2 + 2} fill="var(--ps-surface)" stroke="var(--ps-hairline)" />}
        <g transform={`translate(${-size / 2} ${-size / 2})`}>
            <HeartGlyph size={size} mark="honored" />
        </g>
    </g>
);
