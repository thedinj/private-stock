"use client";

import { useCallback, useEffect, useState } from "react";

import {
    packWide,
    WALL_GAP,
    wallRowHeight,
    wideLayout,
    type Arrangement,
    type TileShape,
} from "@/lib/arrangement";
import { GRID_GAP, SIZED_TRACKS } from "@/lib/gridGeometry";
import { settling } from "@/lib/settling";
import { justify, tileAspect } from "@/lib/showcase/justify";
import { tileGridVars, type TileStep } from "@/lib/tileSize";

import classes from "./TileGrid.module.scss";

/**
 * A browsing grid, in whichever arrangement the viewer chose (§14b, "Arrangements").
 *
 * The library, its tabs and playlists all lay their tiles out here, so a tile needs to know only
 * the box its picture goes in. Even is the browser's own arithmetic; the other two measure, because
 * which tile finishes a row depends on how wide the row is. They draw nothing until they have: measured as the element is attached, before anything is painted, so the
 * flip grid never sees a first layout that was not the real one.
 */
interface GridTile {
    key: string;
    /** The picture's own shape, width over height. */
    aspect: number;
    /** Without a shape, the tile is the ordinary 16:9. `wall` draws its text over its picture. */
    render: (shape: TileShape | undefined, wall: boolean) => React.ReactNode;
}

interface TileGridProps {
    arrangement: Arrangement;
    tileStep: TileStep;
    gallery: boolean;
    tiles: GridTile[];
    /** The next answer is loading and these are the last one's (`settling`). */
    stale: boolean;
    /** Something is ticked: a wall then shows every title, so what is ticked can be read. */
    selecting?: boolean;
    /** The flip grid's ref, where the grid moves. */
    gridRef?: (node: HTMLDivElement | null) => void;
}

export const TileGrid: React.FC<TileGridProps> = ({
    arrangement,
    tileStep,
    gallery,
    tiles,
    stale,
    selecting = false,
    gridRef,
}) => {
    const [node, setNode] = useState<HTMLDivElement | null>(null);
    const [width, setWidth] = useState<number | null>(null);

    const ref = useCallback(
        (element: HTMLDivElement | null) => {
            gridRef?.(element);
            setNode(element);
            if (element) setWidth(element.clientWidth);
        },
        [gridRef]
    );

    useEffect(() => {
        if (!node) return;

        const observer = new ResizeObserver(() => setWidth(node.clientWidth));

        observer.observe(node);

        return () => observer.disconnect();
    }, [node]);

    // One element in every arrangement, so changing it restyles the grid rather than replacing
    // it, and the pictures and previews on screen stay as they are.
    const { className, ...busy } = settling(stale);

    const slots =
        arrangement === "wide"
            ? wideSlots(tiles, width, tileStep, gallery)
            : arrangement === "wall"
              ? wallSlots(tiles, width, tileStep, gallery)
              : null;

    const style: React.CSSProperties =
        arrangement === "wall"
            ? { display: "flex", flexWrap: "wrap", gap: WALL_GAP }
            : arrangement === "wide"
              ? {
                    display: "grid",
                    gridTemplateColumns: `repeat(${wideLayout(width ?? 0, tileStep, gallery).columns}, minmax(0, 1fr))`,
                    gap: GRID_GAP,
                }
              : {
                    display: "grid",
                    // The browser does the column arithmetic, so there is nothing to measure
                    // and nothing to get wrong on the first render.
                    gridTemplateColumns: SIZED_TRACKS,
                    gap: GRID_GAP,
                    ...tileGridVars(tileStep, gallery),
                };

    const wall = arrangement === "wall";

    return (
        <div
            ref={ref}
            className={className}
            {...busy}
            data-selecting={(wall && selecting) || undefined}
            style={style}
        >
            {(arrangement === "even" || width !== null) &&
                tiles.map((tile, index) => (
                    // The slot is what moves; the tile inside it is never animated on its own.
                    <div
                        key={tile.key}
                        data-flip-key={tile.key}
                        className={wall ? classes.wallSlot : undefined}
                        style={slots?.[index].style}
                    >
                        {tile.render(slots?.[index].shape, wall)}
                    </div>
                ))}
        </div>
    );
};

interface Slot {
    style: React.CSSProperties;
    shape: TileShape;
}

const wideSlots = (
    tiles: GridTile[],
    width: number | null,
    tileStep: TileStep,
    gallery: boolean
): Slot[] => {
    const layout = wideLayout(width ?? 0, tileStep, gallery);

    return packWide(
        tiles.map((tile) => tile.aspect),
        layout.columns
    ).map(({ span, whole }) => ({
        style: { gridColumn: `span ${span}`, minWidth: 0 },
        shape: { aspect: layout.aspectOf(span), height: layout.height, whole },
    }));
};

/**
 * The showcase's justified rows (§14f), laid in flow so the flip grid can move them.
 *
 * _Rejected: flex growth alone_, which needs no measuring: it only ever stretches a row, so a
 * picture whose neighbour did not quite fit took a row to itself at twice the height asked for.
 */
const wallSlots = (
    tiles: GridTile[],
    width: number | null,
    tileStep: TileStep,
    gallery: boolean
): Slot[] => {
    const aspects = tiles.map((tile) => tileAspect(tile.aspect, 1));
    // A pixel short: `clientWidth` is rounded, and a row half a pixel too wide would wrap.
    const { rows } = justify(
        aspects,
        Math.max(1, (width ?? 0) - 1),
        wallRowHeight(tileStep, gallery),
        WALL_GAP
    );

    return rows.flatMap((row) =>
        row.tiles.map((tile) => ({
            style: { flex: "none", width: tile.width, height: row.height },
            shape: { aspect: aspects[tile.index], height: null, whole: false },
        }))
    );
};
