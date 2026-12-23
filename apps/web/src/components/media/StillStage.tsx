"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Text } from "@mantine/core";

import { useDismissableIdleControls } from "@/lib/useIdleControls";
import { usePlayerFullscreen } from "@/lib/usePlayerFullscreen";
import { useStillDwell } from "@/lib/useStillDwell";
import { usePictureTap } from "@/lib/useWakingTap";
import type { DwellSeconds } from "@/lib/stageDwell";
import type { StageCaptionContent } from "@/components/stage/StageCaption";
import { StageControls } from "@/components/stage/StageControls";
import type { Size, ZoomPoint } from "@/lib/stage/pictureZoom";
import { DOUBLE_TAP_MS, DOUBLE_TAP_PX, usePictureZoom } from "@/lib/stage/usePictureZoom";
import { useSwipe } from "@/lib/stage/useStageGestures";
import { useStageKeys } from "@/lib/stage/useStageKeys";

import { DwellChoice } from "./DwellChoice";
import { StillSlots } from "./StillSlots";

import classes from "./StillStage.module.scss";

/**
 * A picture on the stage, and its clock (§14b).
 *
 * The still's answer to `VideoPlayer`, and the reason the viewer can now walk a mixed set: it
 * owns the picture, its transport, its failure, its fullscreen and its own end. **What is on the
 * stage is not the same question as what kind of item this is** — a photograph is a still and so
 * is a video awaiting a rendition, which used to leave the stage empty and a rolling show parked
 * in front of it forever.
 *
 * The page keeps the two things that are its own: which mode the stage is in, and what to do when
 * the picture's time is up. That is the same split the capture button and the clip marks already
 * use.
 *
 * **Two elements, one of them showing** — see `StillSlots`, which holds the pictures and says
 * when the one on show can be painted.
 */

/**
 * How soon a second tap must follow the one that opened the full screen to zoom it. Longer than
 * `DOUBLE_TAP_MS`, which is about events handled on a settled screen: these two are timed by when
 * the finger landed, and a hand that is double-tapping does not wait for the screen to change.
 */
const OPENING_DOUBLE_TAP_MS = 500;
/** How long the tap that opened the full screen can still be answered, by `dblclick` too. */
const OPENING_SETTLES_MS = 1_000;

interface StillStageProps {
    /** Which arrival this is. Every latch and clock in here resets on it. */
    mediaId: string;
    /** The picture, or null when there is none to show — a cover that has not been made yet. */
    src: string | null;
    alt: string;
    /** The next picture worth decoding early, and the id it belongs to. */
    preloadMediaId: string | null;
    preloadSrc: string | null;
    /** How long to hold this picture, or null when no show is running. */
    dwellMs: number | null;
    /** Its time is up. The page decides whether that means onward, and whether it counted. */
    onDwellEnded: () => void;
    /** False while something else owns the keyboard, as the enlarged frame view does. */
    hotkeys: boolean;
    /**
     * The hold, and a way to change it, from the bar that is counting it (§14b).
     *
     * Offered here while a show is running because this is the one place that is certainly on
     * screen when a picture's hold matters -- including in full screen, where the page's own
     * Playback menu is out of reach.
     */
    dwellSeconds?: DwellSeconds;
    onDwellSeconds?: (seconds: DwellSeconds) => void;
    /** The way through the set, at the two ends of the bar -- as the player's (`VideoPlayer`). */
    steps?: { previous: (() => void) | null; next: (() => void) | null } | null;
    /** The page's actions on the item, in a "more" menu: the rating and the bin. */
    menuItems?: React.ReactNode;
    /** What is on show, across the top of a full screen while the bar is up (`StageCaption`). */
    caption?: StageCaptionContent | null;
    /** What a full screen adds -- as the player's (`VideoPlayer`). */
    judge?: React.ReactNode;
    suggestion?: React.ReactNode;
    onClose?: () => void;
}

export const StillStage: React.FC<StillStageProps> = ({
    mediaId,
    src,
    alt,
    preloadMediaId,
    preloadSrc,
    dwellMs,
    onDwellEnded,
    hotkeys,
    dwellSeconds,
    onDwellSeconds,
    steps = null,
    menuItems,
    caption = null,
    judge,
    suggestion,
    onClose,
}) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const {
        isFullscreen,
        toggle: toggleFullscreen,
        attachContainer,
    } = usePlayerFullscreen(containerRef);

    /** Named by the picture it belongs to, so the last one's never frames this one. */
    const [measured, setMeasured] = useState<(Size & { mediaId: string }) | null>(null);
    const natural = measured?.mediaId === mediaId ? measured : null;
    const onNaturalSize = useCallback(
        (id: string, size: Size) => setMeasured({ mediaId: id, ...size }),
        []
    );

    const captionRef = useRef<HTMLDivElement | null>(null);
    const barRef = useRef<HTMLDivElement | null>(null);

    const zoom = usePictureZoom({
        pictureId: mediaId,
        picture: natural,
        enabled: isFullscreen,
        // Whether or not they are up: moving the picture is what brings them.
        covered: () => ({
            top: captionRef.current?.offsetHeight ?? 0,
            bottom: barRef.current?.offsetHeight ?? 0,
        }),
    });

    // A finger on a zoomed picture is moving it.
    const swipe = useSwipe(
        isFullscreen && steps && !zoom.zoomed
            ? (direction) => (direction === 1 ? steps.next?.() : steps.previous?.())
            : null
    );

    const [failed, setFailed] = useState(false);
    const [pointerOnBar, setPointerOnBar] = useState(false);

    /**
     * A new picture. The bug §8b warns about and the page shipped for real: the instance
     * survives a step to the next item, so a failure latched on one photograph claimed every
     * later one was broken too.
     */
    useEffect(() => {
        setFailed(false);
    }, [mediaId]);

    const dwell = useStillDwell({
        arrivalKey: mediaId,
        dwellMs,
        onEnded: onDwellEnded,
        // Somebody looking closely is not to have the picture taken away.
        held: zoom.zoomed,
    });
    const { begin } = dwell;

    /** Only the picture on stage may start its clock; `StillSlots` names which it means. */
    const onPaintable = useCallback(
        (id: string) => {
            if (id === mediaId) {
                begin();
            }
        },
        [mediaId, begin]
    );

    const onFailed = useCallback(
        (id: string) => {
            if (id === mediaId) {
                setFailed(true);
            }
        },
        [mediaId]
    );

    /**
     * A picture that cannot be shown at all starts its clock immediately.
     *
     * There is no decode to wait for, and stalling forever on an item whose cover has not been
     * generated is the precise failure this whole mechanism exists to remove.
     */
    useEffect(() => {
        if (src === null || failed) {
            begin();
        }
    }, [src, failed, begin]);

    const { idle: controlsIdle, dismiss: dismissControls } = useDismissableIdleControls(
        isFullscreen,
        useCallback(() => dwell.paused || pointerOnBar, [dwell.paused, pointerOnBar])
    );

    /** What a tap does on a full screen, once it is certain not to be half of a double-tap. */
    const pendingTap = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const later = (act: () => void): void => {
        clearTimeout(pendingTap.current);
        pendingTap.current = setTimeout(act, DOUBLE_TAP_MS);
    };

    useEffect(() => () => clearTimeout(pendingTap.current), [mediaId, isFullscreen]);

    /**
     * The tap in the page that opened the full screen, and the spot on the picture it fell on.
     *
     * The full screen opens on the first tap rather than waiting to see whether a second follows,
     * so a double-tap in the page is one tap that opens and a second that zooms -- onto the spot
     * the first one meant, wherever the picture has moved to since (§14b "Looking closely").
     *
     * Measured on the screen and by when the finger landed, not by the page and when the event is
     * handled: going full screen hides a phone's address bar, which moves the page under a finger
     * that has not moved, and the switch itself delays the second tap's event. The browser's own
     * `dblclick` is listened for as well, in case its idea of a double-tap is the more generous.
     */
    const opening = useRef<{
        screenX: number;
        screenY: number;
        /** The event's own time, when the finger landed. */
        at: number;
        spot: ZoomPoint | null;
    } | null>(null);
    /** A zoom asked for before the full screen has arrived to show it. */
    const zoomOnArrival = useRef<{ spot: ZoomPoint; at: number } | null>(null);

    /** The double-tap `opening` began: zoom now, or as soon as the full screen arrives. */
    const zoomOpening = (): void => {
        const first = opening.current;

        opening.current = null;
        clearTimeout(pendingTap.current);

        if (!first?.spot) return;
        if (isFullscreen) zoom.zoomOnto(first.spot);
        else zoomOnArrival.current = { spot: first.spot, at: Date.now() };
    };

    useEffect(() => {
        opening.current = null;
        zoomOnArrival.current = null;
    }, [mediaId]);

    const { zoomOnto } = zoom;

    useEffect(() => {
        const asked = zoomOnArrival.current;

        if (!isFullscreen || !asked) return;

        zoomOnArrival.current = null;

        // A full screen that took this long to arrive is not the answer to that double-tap.
        if (Date.now() - asked.at < 1_500) zoomOnto(asked.spot);
    }, [isFullscreen, zoomOnto]);

    /** A finger on the picture shows or hides the bar on a full screen, as on the player. */
    const pictureTap = usePictureTap(controlsIdle, isFullscreen, () => later(dismissControls));

    /**
     * The keys live with the thing that can act on them (§14): the show's hold, full screen, and
     * on one the zoom -- which takes the arrows and `-`/`+` that mean a film's time and speed.
     *
     * Each declines a press it has no use for: with no show to hold, Space belongs to the page.
     */
    useStageKeys(
        "viewer",
        {
            play: () => {
                if (dwellMs === null) return false;

                dwell.toggle();
            },
            fullscreen: toggleFullscreen,
            actualSize: (_, event) => isFullscreen && zoom.key(event.key),
            speed: (_, event) => isFullscreen && zoom.key(event.key),
            seek: (_, event) => {
                if (!isFullscreen) return false;
                // Zoomed, they move the picture; and a key held down to pan must not run off
                // through the set.
                if (zoom.key(event.key) || event.repeat) return;

                (event.key === "ArrowLeft" ? steps?.previous : steps?.next)?.();
            },
        },
        hotkeys
    );

    const showEmpty = src === null || failed;
    const opensFullscreen = !isFullscreen && dwellMs === null && !showEmpty;

    return (
        <div
            ref={attachContainer}
            onPointerDown={swipe.onPointerDown}
            onPointerUp={swipe.onPointerUp}
            onPointerCancel={swipe.onPointerCancel}
            className={classes.viewer}
            data-fullscreen={isFullscreen || undefined}
            data-idle={(isFullscreen && controlsIdle) || undefined}
        >
            {/* The pictures are positioned, so they need a box of their own to be positioned in
                — and the bar needs one it is not inside, or it draws across the photograph. */}
            <div
                ref={zoom.plateRef}
                className={classes.plate}
                style={
                    natural
                        ? ({
                              "--ps-still-aspect": `${natural.width} / ${natural.height}`,
                          } as React.CSSProperties)
                        : undefined
                }
                /*
                 * The picture is its own pause button, exactly as the film is.
                 *
                 * Clicking a video toggles it, and a photograph in a running show is the same
                 * gesture aimed at the same thing — reaching for a small button in the bar to
                 * stop on a picture you want to look at is the friction this removes. On the
                 * plate rather than on the active `<img>` so that the letterboxing beside a
                 * portrait photograph answers too, and so that a still with no picture to show
                 * can still be held.
                 *
                 * A finger, on a full screen, shows or hides the bar instead and never holds --
                 * the player's rule (`usePictureTap`); the hold button is in the bar it brings.
                 *
                 * With no show running it is the way into a full screen, and on one a second
                 * press straight after zooms (`usePictureZoom`), which the first waits to see. A
                 * double-tap in the page opens the full screen and zooms in one go (`opening`).
                 */
                data-toggles={(dwellMs !== null && !zoom.zoomed) || undefined}
                data-opens={opensFullscreen || undefined}
                data-zoomed={zoom.zoomed || undefined}
                {...zoom.plateProps}
                onPointerDown={(event) => {
                    zoom.plateProps.onPointerDown(event);
                    pictureTap.onPointerDown(event);
                }}
                onClick={(event) => {
                    if (swipe.wasSwipe() || zoom.wasDrag()) return;

                    const first = opening.current;
                    const since = first ? event.timeStamp - first.at : Infinity;

                    if (since > OPENING_SETTLES_MS) opening.current = null;

                    if (
                        first &&
                        since <= OPENING_DOUBLE_TAP_MS &&
                        Math.hypot(event.screenX - first.screenX, event.screenY - first.screenY) <=
                            DOUBLE_TAP_PX
                    ) {
                        zoomOpening();

                        return;
                    }

                    // The full screen is on its way: a second press must not ask for it again,
                    // which would take it away if it had already arrived.
                    if (first && since <= OPENING_SETTLES_MS && !isFullscreen) return;

                    if (zoom.tap(event)) {
                        clearTimeout(pendingTap.current);

                        return;
                    }

                    pictureTap.tap(() => {
                        if (opensFullscreen) {
                            opening.current = {
                                screenX: event.screenX,
                                screenY: event.screenY,
                                at: event.timeStamp,
                                spot: zoom.onPicture(event),
                            };
                            toggleFullscreen();
                        } else if (dwellMs === null || zoom.zoomed) return;
                        else if (isFullscreen) later(dwell.toggle);
                        else dwell.toggle();
                    });
                }}
                onDoubleClick={(event) => {
                    const first = opening.current;

                    if (first && event.timeStamp - first.at <= OPENING_SETTLES_MS) zoomOpening();
                }}
            >
                <div ref={zoom.lensRef} className={classes.lens}>
                    <StillSlots
                        mediaId={mediaId}
                        src={src}
                        alt={alt}
                        preloadMediaId={preloadMediaId}
                        preloadSrc={preloadSrc}
                        onPaintable={onPaintable}
                        onFailed={onFailed}
                        onNaturalSize={onNaturalSize}
                    />
                </div>

                {showEmpty && (
                    <div className={classes.empty}>
                        <Text size="sm" c="dimmed">
                            {src === null
                                ? "There is no picture for this yet."
                                : "This picture could not be displayed. The file may have been moved, or this browser may not read its format."}
                        </Text>
                    </div>
                )}
            </div>

            {/* Always here, for full screen: a photograph with no show running used to have no
                bar at all, so `f` was the only way to give it the screen while a film always
                had a button. The hold and its line appear only while a show runs -- a pause
                button for a clock that is not counting is a lie. */}
            <StageControls
                overlay={isFullscreen}
                hidden={controlsIdle}
                onHover={setPointerOnBar}
                barRef={barRef}
                captionRef={captionRef}
                caption={caption}
                fullscreen={{ on: isFullscreen, toggle: toggleFullscreen }}
                close={onClose ? { label: "Close", onClose } : null}
                steps={steps}
                play={
                    dwellMs === null
                        ? null
                        : {
                              state: dwell.paused ? "paused" : "playing",
                              toggle: dwell.toggle,
                              labels: { play: "Resume the show", pause: "Hold here" },
                          }
                }
                middle={
                    dwellMs !== null && (
                        <div
                            /*
                             * Remounted per picture and per dwell length, which is what restarts
                             * the sweep. Deliberately *not* per resume: the line pauses where it
                             * is and carries on, because a bar that jumped back to empty after a
                             * hold would be describing a clock nobody is running.
                             */
                            key={`${mediaId}:${dwellMs}`}
                            className={classes.dwell}
                            data-held={!dwell.running || undefined}
                            style={{ "--ps-dwell": `${dwellMs}ms` } as React.CSSProperties}
                        />
                    )
                }
                judge={judge}
                suggestion={suggestion}
                extras={
                    isFullscreen && natural
                        ? [
                              {
                                  id: "zoom",
                                  action: "actualSize",
                                  label: zoom.zoomed ? "Fit to the screen" : "Actual size",
                                  glyph: <span className={classes.zoom}>{zoom.label}</span>,
                                  active: zoom.zoomed,
                                  wide: true,
                                  onPhone: "row",
                                  onClick: zoom.toggle,
                              },
                          ]
                        : []
                }
                settings={
                    dwellMs !== null && dwellSeconds !== undefined && onDwellSeconds
                        ? {
                              label: "How long each picture is held",
                              glyph: `${dwellSeconds}s`,
                              panel: <DwellChoice value={dwellSeconds} onChange={onDwellSeconds} />,
                          }
                        : null
                }
                menuItems={menuItems}
            />
        </div>
    );
};
