"use client";

import { Drawer, Stack } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";

import type { MediaKind } from "@private-stock/core";

import { StillStage } from "@/components/media/StillStage";
import { VideoPlayer } from "@/components/VideoPlayer";
import { useCloseOnBack } from "@/lib/useCloseOnBack";

import classes from "./ReviewDrawer.module.scss";

/** Nothing here is a show, so no picture's time is ever up. */
const NEVER = (): void => undefined;

/**
 * An item played beside a review rather than instead of it: a copy among duplicates (§10i), the
 * item a face was found in (§5f). The viewer's own player, with its bar and its keys -- these had
 * the browser's, which know none of them.
 *
 * It starts silent and records nothing: a look taken to settle a question is not a viewing, and a
 * reviewer opens dozens. It fades rather than slides, because a drawer held in place by a
 * transform would confine the player's full screen to itself.
 */
export const ReviewDrawer: React.FC<{
    /** Null while closed. */
    item: { mediaId: string; kind: MediaKind; durationMs: number | null } | null;
    startAtMs: number;
    onClose: () => void;
    title: React.ReactNode;
    alt: string;
    positionRef?: { current: number };
    /** False where the digits choose among what is being reviewed. */
    numberRow?: boolean;
    /** Over the picture: the choice of which to play. */
    above?: React.ReactNode;
    children?: React.ReactNode;
}> = ({ item, startAtMs, onClose, title, alt, positionRef, numberRow = true, above, children }) => {
    const isPhone = useMediaQuery("(max-width: 48em)");

    // Back closes it, not the review under it.
    useCloseOnBack(item !== null, onClose);

    return (
        <Drawer
            opened={item !== null}
            onClose={onClose}
            position={isPhone ? "bottom" : "right"}
            size={isPhone ? "85%" : "xl"}
            title={title}
            transitionProps={{ transition: "fade" }}
            classNames={{ content: classes.content }}
            // A pinch zooms, for a watermark OCR missed.
            removeScrollProps={{ allowPinchZoom: true }}
        >
            {item && (
                <Stack gap="sm">
                    {above}
                    {item.kind === "video" ? (
                        <VideoPlayer
                            key={`${item.mediaId}:${startAtMs}`}
                            mediaId={item.mediaId}
                            durationMs={item.durationMs}
                            startAtMs={startAtMs}
                            spriteVttUrl={null}
                            autoPlay
                            startMuted
                            reportProgress={false}
                            positionRef={positionRef}
                            numberRow={numberRow}
                        />
                    ) : (
                        <StillStage
                            mediaId={item.mediaId}
                            src={`/api/media/${encodeURIComponent(item.mediaId)}/stream`}
                            alt={alt}
                            preloadMediaId={null}
                            preloadSrc={null}
                            dwellMs={null}
                            onDwellEnded={NEVER}
                            hotkeys
                        />
                    )}
                    {children}
                </Stack>
            )}
        </Drawer>
    );
};
