"use client";

import { useMemo } from "react";
import { Box } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";

import { useHonoredTags } from "@/lib/api/tags";
import { nudge, videosAxis } from "@/lib/tagScatter";

import { HonoredPoint } from "./TagMark";
import classes from "./TagScatter.module.scss";

/**
 * Tags drawn by how many videos they hold, across on a log scale, against how the viewer rates
 * them, up. The one drawing behind the tag list's map (§6 "The map") and the Insights taste
 * quadrant (§14i): the frame, the axes, the dots and how they answer a pointer or a key are
 * here, and each caller adds only what its question needs -- corners, split lines, a tray.
 *
 * Every dot is a button with a finger-sized target, nudged a little by its id so equal figures
 * are a cloud rather than one dot. Points with no value yet wait in the tray beneath, when the
 * caller asks for one. An honored tag is a crowned heart instead of a dot (§6 "Honors"), drawn
 * after the rest so no dot covers it.
 */

export interface ScatterPoint {
    id: string;
    name: string;
    videos: number;
    /** Up; null for the tray. */
    value: number | null;
    favorite: boolean;
}

/** Where things fall, for what a caller draws beneath the dots or lays over the plot. */
export interface ScatterFrame {
    x: (videos: number) => number;
    y: (value: number) => number;
    left: number;
    right: number;
    top: number;
    bottom: number;
}

interface TagScatterProps<P extends ScatterPoint> {
    points: P[];
    /** The plot's height, without the tray. */
    height: number;
    /** Up: the range, bottom to top, and its labelled rules. */
    values: { min: number; max: number; ticks: { value: number; label: string }[] };
    /** Across: see `videosAxis`. */
    across?: { from?: number; atLeast?: number };
    label: string;
    /** Each dot's words for a screen reader. */
    describe: (point: P) => string;
    /** The dot that is lit: hovered, focused or picked. */
    active?: string | null;
    /** Dots set back, as a corner's chosen. */
    dim?: (point: P) => boolean;
    onPick: (point: P) => void;
    onHover?: (point: P | null) => void;
    /** The tray's words: drawn only when given, and holds the points with no value. */
    tray?: string;
    /** SVG beneath the dots. */
    underlay?: (frame: ScatterFrame) => React.ReactNode;
    /** HTML over the plot, positioned in the same pixels. */
    overlay?: (frame: ScatterFrame) => React.ReactNode;
    /** What floats over the active dot. */
    callout?: (point: P) => React.ReactNode;
}

const PAD = { left: 40, right: 16, top: 16, bottom: 28 };
const TRAY = 56;
/** Beneath a plot with no tray: the row the "videos" caption sits on. */
const CAPTION = 20;

export const TagScatter = <P extends ScatterPoint>({
    points,
    height,
    values,
    across,
    label,
    describe,
    active = null,
    dim,
    onPick,
    onHover,
    tray,
    underlay,
    overlay,
    callout,
}: TagScatterProps<P>) => {
    const { ref, width } = useElementSize();
    const axis = useMemo(
        () =>
            videosAxis(
                points.map((point) => point.videos),
                across
            ),
        [points, across]
    );
    const honored = useHonoredTags();
    const placed = useMemo(
        () =>
            points
                .map((point) => ({
                    point,
                    offset: nudge(point.id),
                    crowned: honored.has(point.id),
                }))
                .sort((a, b) => Number(a.crowned) - Number(b.crowned)),
        [points, honored]
    );

    const right = Math.max(PAD.left, width - PAD.right);
    const bottom = height - PAD.bottom;
    const frame: ScatterFrame = {
        x: (videos) => PAD.left + axis.at(videos) * (right - PAD.left),
        y: (value) =>
            PAD.top + ((values.max - value) / (values.max - values.min)) * (bottom - PAD.top),
        left: PAD.left,
        right,
        top: PAD.top,
        bottom,
    };
    const trayY = height + TRAY / 2 + 8;
    const at = (point: P): [number, number] => [
        frame.x(point.videos),
        point.value === null ? trayY : frame.y(point.value),
    ];
    const shown = tray === undefined ? placed.filter(({ point }) => point.value !== null) : placed;
    const unrated = placed.length - placed.filter(({ point }) => point.value !== null).length;
    const lit = active === null ? undefined : points.find((point) => point.id === active);

    return (
        <Box ref={ref} className={classes.plot}>
            {width > 0 && (
                <svg
                    width={width}
                    height={height + (tray === undefined ? CAPTION : TRAY)}
                    role="group"
                    aria-label={label}
                >
                    {values.ticks.map((tick) => (
                        <g key={tick.value}>
                            <line
                                x1={PAD.left}
                                x2={right}
                                y1={frame.y(tick.value)}
                                y2={frame.y(tick.value)}
                                className={classes.rule}
                            />
                            <text
                                x={PAD.left - 8}
                                y={frame.y(tick.value) + 4}
                                className={classes.tick}
                                textAnchor="end"
                            >
                                {tick.label}
                            </text>
                        </g>
                    ))}
                    {axis.ticks.map((tick) => (
                        <text
                            key={tick}
                            x={frame.x(tick)}
                            y={height - 8}
                            className={classes.tick}
                            textAnchor="middle"
                        >
                            {tick.toLocaleString()}
                        </text>
                    ))}

                    {tray !== undefined && (
                        <>
                            <line
                                x1={PAD.left}
                                x2={right}
                                y1={height + 4}
                                y2={height + 4}
                                className={classes.rule}
                            />
                            <text x={PAD.left} y={height + 20} className={classes.axis}>
                                {tray} · {unrated.toLocaleString()}
                            </text>
                        </>
                    )}
                    <text
                        x={right}
                        y={tray === undefined ? height + 12 : height + 20}
                        className={classes.axis}
                        textAnchor="end"
                    >
                        videos →
                    </text>

                    {underlay?.(frame)}

                    {shown.map(({ point, offset: [dx, dy], crowned }) => {
                        const [cx, cy] = at(point);

                        return (
                            <g
                                key={point.id}
                                className={classes.dot}
                                data-favorite={point.favorite || undefined}
                                data-honored={crowned || undefined}
                                data-active={point.id === active || undefined}
                                data-dim={dim?.(point) || undefined}
                                role="button"
                                tabIndex={0}
                                aria-label={`${describe(point)}${crowned ? ", honoured" : ""}`}
                                onClick={() => onPick(point)}
                                onKeyDown={(event) => {
                                    if (event.key === "Enter" || event.key === " ") {
                                        event.preventDefault();
                                        onPick(point);
                                    }
                                }}
                                onMouseEnter={() => onHover?.(point)}
                                onMouseLeave={() => onHover?.(null)}
                                onFocus={() => onHover?.(point)}
                                onBlur={() => onHover?.(null)}
                            >
                                <circle cx={cx + dx} cy={cy + dy} r={12} fill="transparent" />
                                <circle
                                    cx={cx + dx}
                                    cy={cy + dy}
                                    r={crowned ? 10 : point.favorite ? 5 : 4}
                                    className={classes.mark}
                                />
                                {crowned && (
                                    <HonoredPoint
                                        x={cx + dx}
                                        y={cy + dy}
                                        size={point.id === active ? 22 : 18}
                                    />
                                )}
                            </g>
                        );
                    })}
                </svg>
            )}

            {width > 0 && overlay?.(frame)}

            {width > 0 && lit && callout && (
                <Box
                    className={classes.callout}
                    style={{
                        left: at(lit)[0],
                        top: at(lit)[1],
                        // Slid along with the dot, so a dot at either edge keeps its words inside.
                        transform: `translate(-${Math.round((at(lit)[0] / width) * 100)}%, calc(-100% - 12px))`,
                    }}
                    aria-hidden
                >
                    {callout(lit)}
                </Box>
            )}
        </Box>
    );
};
