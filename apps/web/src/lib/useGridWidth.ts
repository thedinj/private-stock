import { useCallback, useEffect, useState } from "react";

/**
 * A grid's width, for a layout that has to know it.
 *
 * Measured as the element is attached, before anything is painted, so a grid that draws nothing
 * until it has a width never shows -- or lets the flip grid record -- a layout that was not the
 * real one. `gridRef` is the flip grid's own ref, where there is one.
 */
export const useGridWidth = (
    gridRef?: (node: HTMLDivElement | null) => void
): [ref: (node: HTMLDivElement | null) => void, width: number | null] => {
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

    return [ref, width];
};
