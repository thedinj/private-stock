"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { prefersReducedMotion } from "@/lib/motion";

import {
    FITTED,
    isFitted,
    settle,
    snapToPixels,
    steppedScale,
    tapScale,
    zoomAt,
    zoomFrame,
    zoomLabel,
    type Covered,
    type Size,
    type ZoomFrame,
    type ZoomPoint,
    type ZoomView,
} from "./pictureZoom";

/**
 * Looking closely at a picture (§14b): the wheel, a drag, a pinch, a double-tap and the keys.
 *
 * Two elements: the **plate**, the box that clips and takes the gestures, and the **lens** filling
 * it, which carries the transform. The picture inside the lens is fitted to it by CSS and knows
 * nothing of this.
 *
 * The transform is written straight to the lens, so a drag is not sixty renders a second; only
 * whether it is zoomed, and the label once a gesture ends, are state. No `will-change`: it makes
 * the browser enlarge a bitmap of the fitted picture instead of drawing the picture larger, which
 * is the one thing 1:1 must not do.
 */

/** Two taps this close together are one gesture, so a lone tap's action waits this long. */
export const DOUBLE_TAP_MS = 300;
export const DOUBLE_TAP_PX = 40;

/** Travel that makes a press a drag rather than a tap. */
const DRAG_PX = 6;

const KEY_FACTOR = 1.25;
const KEY_PAN_PX = 120;

/** Close enough to fitted to be it, when a gesture ends. */
const NEARLY_FITTED = 0.05;

/** How quickly a flung picture comes to rest. */
const GLIDE_MS = 180;

const middle = (points: readonly ZoomPoint[]): ZoomPoint => ({
    x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
    y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
});

const ARROWS: Readonly<Record<string, ZoomPoint>> = {
    ArrowLeft: { x: KEY_PAN_PX, y: 0 },
    ArrowRight: { x: -KEY_PAN_PX, y: 0 },
    ArrowUp: { x: 0, y: KEY_PAN_PX },
    ArrowDown: { x: 0, y: -KEY_PAN_PX },
};

export const usePictureZoom = (input: {
    /** Which picture. Another one starts fitted. */
    pictureId: string | null;
    /** The picture's own pixels; null until known, and until then there is nothing to zoom. */
    picture: Size | null;
    /** False where gestures belong to the page. */
    enabled: boolean;
    /** How much of the plate's ends controls are laid over: a zoomed picture moves clear of them. */
    covered?: () => Covered;
}) => {
    const { pictureId, picture, enabled, covered } = input;

    const [plate, setPlate] = useState<HTMLElement | null>(null);
    const lensRef = useRef<HTMLDivElement | null>(null);
    const [zoomed, setZoomed] = useState(false);
    const [label, setLabel] = useState("Fit");

    const view = useRef<ZoomView>(FITTED);
    const pointers = useRef(new Map<number, ZoomPoint>());
    /** Travelled too far, or had a second finger, to be a tap. */
    const dragged = useRef(false);
    const origin = useRef<ZoomPoint>({ x: 0, y: 0 });
    const speed = useRef({ x: 0, y: 0, at: 0 });
    const lastTap = useRef<(ZoomPoint & { at: number }) | null>(null);
    const gliding = useRef(0);

    const latest = useRef({ picture, enabled, plate, covered });

    latest.current = { picture, enabled, plate, covered };

    const frame = useCallback((): ZoomFrame | null => {
        const now = latest.current;

        if (!now.enabled || !now.plate || !now.picture) return null;

        const within = zoomFrame(
            { width: now.plate.clientWidth, height: now.plate.clientHeight },
            now.picture,
            window.devicePixelRatio
        );

        return within && now.covered ? { ...within, covered: now.covered() } : within;
    }, []);

    const stopGlide = useCallback(() => cancelAnimationFrame(gliding.current), []);

    /** `moving` is mid-gesture: the label and the pixel snap can wait for the end of it. */
    const show = useCallback(
        (next: ZoomView, how: "moving" | "settled" | "eased", within: ZoomFrame | null): void => {
            const lens = lensRef.current;
            const at = latest.current.plate;

            view.current = next;
            setZoomed(!isFitted(next));
            if (how !== "moving") setLabel(zoomLabel(next, within));

            if (!lens) return;

            let drawn = next;

            if (how !== "moving" && within && at) {
                const bounds = at.getBoundingClientRect();

                drawn = snapToPixels(
                    next,
                    within,
                    { x: bounds.left, y: bounds.top },
                    window.devicePixelRatio
                );
            }

            lens.style.transition =
                how === "eased" && !prefersReducedMotion() ? "transform 180ms ease" : "";
            lens.style.transform = isFitted(drawn)
                ? ""
                : `translate(${drawn.x}px, ${drawn.y}px) scale(${drawn.scale})`;
        },
        []
    );

    /** A client point, from the plate's centre. */
    const fromCentre = useCallback((x: number, y: number): ZoomPoint => {
        const bounds = latest.current.plate?.getBoundingClientRect();

        return bounds
            ? { x: x - bounds.left - bounds.width / 2, y: y - bounds.top - bounds.height / 2 }
            : { x: 0, y: 0 };
    }, []);

    const forget = useCallback(() => {
        stopGlide();
        pointers.current.clear();
        lastTap.current = null;
    }, [stopGlide]);

    /**
     * Another picture, or no longer full screen: fitted again, before it is painted. From a zoom
     * the pictures cut rather than cross-fade (`data-cut`): the one leaving has just lost its
     * zoom too, and would be seen jumping back to fitted.
     */
    useLayoutEffect(() => {
        forget();

        if (isFitted(view.current)) return;

        const lens = lensRef.current;

        if (lens) lens.dataset.cut = "";
        show(FITTED, "settled", null);

        if (!lens) return;

        const timer = setTimeout(() => delete lens.dataset.cut, 100);

        return () => {
            clearTimeout(timer);
            delete lens.dataset.cut;
        };
    }, [pictureId, enabled, forget, show]);

    useEffect(() => stopGlide, [stopGlide]);

    useEffect(() => {
        if (!plate || !enabled) return;

        // Bound here because React's wheel listener is passive, and the page must not scroll or
        // (a trackpad's pinch arrives as Ctrl and the wheel) zoom itself.
        const onWheel = (event: WheelEvent): void => {
            const within = frame();

            event.preventDefault();
            if (!within) return;

            stopGlide();

            const lines = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : 33;
            const travel = Math.max(-150, Math.min(150, event.deltaY * lines));
            const factor = Math.exp(-travel * (event.ctrlKey ? 0.01 : 0.002));
            const from = view.current;

            show(
                zoomAt(
                    from,
                    steppedScale(from.scale, factor, within),
                    fromCentre(event.clientX, event.clientY),
                    within
                ),
                "settled",
                within
            );
        };

        const onResize = (): void => {
            const within = frame();

            if (within && !isFitted(view.current)) {
                show(settle(view.current, within), "settled", within);
            }
        };

        const observer = new ResizeObserver(onResize);

        observer.observe(plate);
        plate.addEventListener("wheel", onWheel, { passive: false });

        return () => {
            observer.disconnect();
            plate.removeEventListener("wheel", onWheel);
        };
    }, [plate, enabled, frame, fromCentre, show, stopGlide]);

    /** Fitted to 1:1 and back, about the middle. */
    const toggle = useCallback(() => {
        const within = frame();

        if (!within) return;

        stopGlide();
        show(
            isFitted(view.current)
                ? zoomAt(view.current, within.native, { x: 0, y: 0 }, within)
                : FITTED,
            "eased",
            within
        );
    }, [frame, show, stopGlide]);

    /** A zoom key, or an arrow on a zoomed picture. False when the press is not this one's. */
    const key = useCallback(
        (pressed: string): boolean => {
            const within = frame();

            if (!within) return false;

            const from = view.current;
            const arrow = ARROWS[pressed];

            if (pressed === "z") {
                toggle();
            } else if (arrow && from.scale > 1 && !isFitted(from)) {
                stopGlide();
                show(
                    settle({ ...from, x: from.x + arrow.x, y: from.y + arrow.y }, within),
                    "settled",
                    within
                );
            } else if ("+=-_".includes(pressed) && pressed.length === 1) {
                const factor = "+=".includes(pressed) ? KEY_FACTOR : 1 / KEY_FACTOR;

                stopGlide();
                show(
                    zoomAt(from, steppedScale(from.scale, factor, within), { x: 0, y: 0 }, within),
                    "eased",
                    within
                );
            } else {
                return false;
            }

            return true;
        },
        [frame, show, stopGlide, toggle]
    );

    /** Whether the press now ending moved, and so is not a tap. */
    const wasDrag = useCallback(() => dragged.current, []);

    /** A tap. True when it was the second of two, and has zoomed. */
    const tap = useCallback(
        (event: { clientX: number; clientY: number }): boolean => {
            const within = frame();

            if (!within || dragged.current) return false;

            const last = lastTap.current;
            const now = { x: event.clientX, y: event.clientY, at: Date.now() };

            if (
                !last ||
                now.at - last.at > DOUBLE_TAP_MS ||
                Math.hypot(now.x - last.x, now.y - last.y) > DOUBLE_TAP_PX
            ) {
                lastTap.current = now;

                return false;
            }

            lastTap.current = null;
            show(
                isFitted(view.current)
                    ? zoomAt(view.current, tapScale(within), fromCentre(now.x, now.y), within)
                    : FITTED,
                "eased",
                within
            );

            return true;
        },
        [frame, fromCentre, show]
    );

    /**
     * Where a client point falls on the picture as fitted to the plate, as a share of its size
     * from its centre: the same spot on a plate of any other size. Read whether or not zooming is
     * enabled, so that a tap in the page can name what a full screen should zoom onto.
     */
    const onPicture = useCallback(
        (event: { clientX: number; clientY: number }): ZoomPoint | null => {
            const { plate: at, picture: size } = latest.current;
            const within = at
                ? zoomFrame(
                      { width: at.clientWidth, height: at.clientHeight },
                      size ?? { width: 0, height: 0 },
                      1
                  )
                : null;

            if (!within) return null;

            const point = fromCentre(event.clientX, event.clientY);

            return { x: point.x / within.fitted.width, y: point.y / within.fitted.height };
        },
        [fromCentre]
    );

    /** As a double-tap from fitted, onto a spot `onPicture` named. */
    const zoomOnto = useCallback(
        (spot: ZoomPoint): void => {
            const within = frame();

            if (!within) return;

            stopGlide();
            show(
                zoomAt(
                    FITTED,
                    tapScale(within),
                    { x: spot.x * within.fitted.width, y: spot.y * within.fitted.height },
                    within
                ),
                "eased",
                within
            );
        },
        [frame, show, stopGlide]
    );

    const plateProps = useMemo(() => {
        const lift = (event: React.PointerEvent): void => {
            if (!pointers.current.delete(event.pointerId) || pointers.current.size > 0) return;

            const within = frame();

            if (!within) return;

            // A pinch let go a hair from fitted meant fitted, and would otherwise lock the swipe.
            const meant = Math.abs(view.current.scale - 1) < NEARLY_FITTED ? FITTED : view.current;

            show(meant, "settled", within);

            const { x, y, at } = speed.current;

            // A finger that stopped before lifting put the picture down; only a moving one flung it.
            if (
                event.pointerType === "mouse" ||
                event.type === "pointercancel" ||
                isFitted(view.current) ||
                event.timeStamp - at > 60 ||
                Math.hypot(x, y) < 0.1 ||
                prefersReducedMotion()
            ) {
                return;
            }

            let before = performance.now();
            let left = 1;

            const glide = (time: number): void => {
                const elapsed = Math.max(0, time - before);

                before = time;
                left *= Math.exp(-elapsed / GLIDE_MS);

                const done = left < 0.03;

                show(
                    settle(
                        {
                            ...view.current,
                            x: view.current.x + x * left * elapsed,
                            y: view.current.y + y * left * elapsed,
                        },
                        within
                    ),
                    done ? "settled" : "moving",
                    within
                );

                if (!done) gliding.current = requestAnimationFrame(glide);
            };

            gliding.current = requestAnimationFrame(glide);
        };

        return {
            onPointerDown: (event: React.PointerEvent): void => {
                if (event.isPrimary) {
                    // Whatever was down before has been lost track of.
                    pointers.current.clear();
                    dragged.current = false;
                }

                if (!frame() || (event.pointerType === "mouse" && event.button !== 0)) return;

                stopGlide();
                pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
                speed.current = { x: 0, y: 0, at: 0 };

                if (pointers.current.size > 1) dragged.current = true;
                else origin.current = { x: event.clientX, y: event.clientY };
            },
            onPointerMove: (event: React.PointerEvent): void => {
                const held = pointers.current;
                const was = held.get(event.pointerId);
                const within = was ? frame() : null;

                if (!was || !within) return;

                const before = [...held.values()].slice(0, 2);

                held.set(event.pointerId, { x: event.clientX, y: event.clientY });

                const after = [...held.values()].slice(0, 2);
                const from = view.current;

                if (
                    Math.hypot(event.clientX - origin.current.x, event.clientY - origin.current.y) >
                    DRAG_PX
                ) {
                    if (
                        !dragged.current &&
                        event.pointerType === "mouse" &&
                        event.currentTarget instanceof Element
                    ) {
                        // So a drag off the edge of the window is still this drag.
                        event.currentTarget.setPointerCapture(event.pointerId);
                    }
                    dragged.current = true;
                }

                const a = middle(before);
                const b = middle(after);

                if (after.length === 2) {
                    const spread = (points: ZoomPoint[]): number =>
                        Math.max(
                            1,
                            Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y)
                        );
                    const scale = from.scale * (spread(after) / spread(before));
                    const moved = { ...from, x: from.x + b.x - a.x, y: from.y + b.y - a.y };

                    show(zoomAt(moved, scale, fromCentre(b.x, b.y), within), "moving", within);
                } else if (dragged.current && !isFitted(from)) {
                    const elapsed = Math.max(
                        1,
                        event.timeStamp - (speed.current.at || event.timeStamp - 16)
                    );

                    speed.current = {
                        x: (b.x - a.x) / elapsed,
                        y: (b.y - a.y) / elapsed,
                        at: event.timeStamp,
                    };
                    show(
                        settle({ ...from, x: from.x + b.x - a.x, y: from.y + b.y - a.y }, within),
                        "moving",
                        within
                    );
                }
            },
            onPointerUp: lift,
            onPointerCancel: lift,
            // A mouse dragging an <img> would otherwise pick it up.
            onDragStart: (event: React.DragEvent): void => {
                if (frame()) event.preventDefault();
            },
        };
    }, [frame, fromCentre, show, stopGlide]);

    return {
        plateRef: setPlate,
        lensRef,
        plateProps,
        zoomed,
        label,
        toggle,
        key,
        tap,
        wasDrag,
        onPicture,
        zoomOnto,
    };
};
