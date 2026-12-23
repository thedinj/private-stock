"use client";

import { useState } from "react";
import {
    Badge,
    Box,
    Button,
    Group,
    Image,
    Menu,
    Modal,
    Text,
    TextInput,
    UnstyledButton,
} from "@mantine/core";

import type { MediaFrame } from "@private-stock/core";

import {
    FullscreenGlyph,
    PencilGlyph,
    StillGlyph,
    TrashGlyph,
    UndoGlyph,
} from "@/components/media/Glyph";
import { FrameLightbox } from "@/components/media/FrameLightbox";
import { useRenameCapture } from "@/lib/api/captures";
import { useDeleteCapture, useSetCover } from "@/lib/api/frames";
import { formatTimecode } from "@/lib/timecode";

import classes from "./FrameStrip.module.scss";

/**
 * The frames of an item, as a short timeline (§13).
 *
 * **A tap goes to the frame's moment**, the way a tap on the contact sheet does, and leaves
 * play or pause as it was. The strip is a row of moments in the video, so going there is what
 * tapping one promises. It used to enlarge instead — a still was something to look at — which
 * made the row the one picture of this film that did not lead into it.
 *
 * **One row, in video order**: the generated frames and the captures together, at one size.
 * Left to right is forward through the film, so where a tile sits says when it is. Two rows —
 * captures first — kept somebody's own stills from hiding behind five guesses, but once a tap
 * means "go there" two rows are two timelines that disagree. A capture is told apart by the
 * contact sheet's own mark, a dot beside its time.
 *
 * **Everything that changes something is in the tile's menu**, in words: choosing the cover,
 * going back to the automatic one, enlarging, the caption, discarding. One trigger per tile
 * rather than a glyph per action, the same on every device: four 44px buttons do not fit on a
 * thumbnail, and a menu says what each action is where a glyph only hints.
 */

interface FrameStripProps {
    mediaId: string;
    /** In video order, as `listFrames` returns them. */
    frames: MediaFrame[];
    /** Move the player to where a frame was taken. */
    onSeek: (atMs: number) => void;
    /** Told when the enlarged view opens or closes, so the player can release the keyboard. */
    onLightboxChange?: (open: boolean) => void;
}

const TILE = { width: 160, height: 90 };

/** The vertical ellipsis the menu hangs from. */
const MoreGlyph = () => (
    <svg viewBox="0 0 24 24" width={16} height={16} fill="currentColor" aria-hidden="true">
        <circle cx="12" cy="5.5" r="1.9" />
        <circle cx="12" cy="12" r="1.9" />
        <circle cx="12" cy="18.5" r="1.9" />
    </svg>
);

/**
 * A capture's caption, written in a small dialogue.
 *
 * Its own dialogue rather than the enlarged view, which also carries a caption field: asking
 * for a caption should not first throw a full-screen picture over the page.
 */
const CaptionDialog: React.FC<{
    frame: MediaFrame | null;
    onClose: () => void;
    onSave: (artifactId: string, label: string | null) => void;
}> = ({ frame, onClose, onSave }) => (
    <Modal opened={frame !== null} onClose={onClose} title="Caption" centered>
        {frame && (
            <form
                onSubmit={(event) => {
                    event.preventDefault();

                    const next = String(
                        new FormData(event.currentTarget).get("label") ?? ""
                    ).trim();

                    if (next !== (frame.label ?? "")) onSave(frame.artifactId, next || null);
                    onClose();
                }}
            >
                <TextInput
                    name="label"
                    aria-label="Caption"
                    placeholder="Add a caption"
                    description="Seen by everyone who can see this item"
                    maxLength={200}
                    defaultValue={frame.label ?? ""}
                    data-autofocus
                />
                <Group justify="flex-end" mt="md">
                    <Button variant="default" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button type="submit" color="brass">
                        Save
                    </Button>
                </Group>
            </form>
        )}
    </Modal>
);

export const FrameStrip: React.FC<FrameStripProps> = ({
    mediaId,
    frames,
    onSeek,
    onLightboxChange,
}) => {
    const setCover = useSetCover(mediaId);
    const removeCapture = useDeleteCapture(mediaId);
    const renameCapture = useRenameCapture();

    const [openId, setOpenId] = useState<string | null>(null);
    const [captioning, setCaptioning] = useState<MediaFrame | null>(null);

    const busy = setCover.isPending || removeCapture.isPending;

    const open = (artifactId: string | null) => {
        setOpenId(artifactId);
        onLightboxChange?.(artifactId !== null);
    };

    const rename = (artifactId: string, label: string | null) =>
        renameCapture.mutate({ mediaId, artifactId, label });

    /**
     * The cover items, which depend on what this frame is.
     *
     * The generator's own frame (`kind: "cover"`) *is* the automatic cover — choosing it is
     * stored as no choice at all (`setCover`) — so it is named that way rather than as one more
     * picture to pick. A chosen cover offers the way back to it, which before was only there for
     * anyone who knew that picking the 10% frame meant "automatic".
     */
    const coverItems = (frame: MediaFrame) => {
        const automatic = frame.kind === "cover";

        if (frame.isCover) {
            return automatic ? null : (
                <Menu.Item
                    leftSection={<UndoGlyph size={16} />}
                    disabled={busy}
                    onClick={() => setCover.mutate({ artifactId: null })}
                >
                    Use automatic cover
                </Menu.Item>
            );
        }

        // Not offered at all for a capture whose cover-sized rendering was never written.
        if (!frame.coverable) return null;

        return (
            <Menu.Item
                leftSection={automatic ? <UndoGlyph size={16} /> : <StillGlyph size={16} />}
                disabled={busy}
                onClick={() => setCover.mutate({ artifactId: automatic ? null : frame.artifactId })}
            >
                {automatic ? "Use automatic cover" : "Use as cover"}
            </Menu.Item>
        );
    };

    const tile = (frame: MediaFrame) => {
        const at = frame.atMs === null ? null : formatTimecode(frame.atMs);
        const capture = frame.source === "user";

        return (
            <Box
                key={frame.artifactId}
                className={classes.tile}
                data-cover={frame.isCover || undefined}
                style={{ width: TILE.width, height: TILE.height, opacity: busy ? 0.6 : 1 }}
            >
                {/* A frame with no moment — none should reach a video's strip, but the field is
                    nullable — enlarges instead, since there is nowhere to go. */}
                <UnstyledButton
                    className={classes.picture}
                    onClick={() =>
                        frame.atMs === null ? open(frame.artifactId) : onSeek(frame.atMs)
                    }
                    aria-label={
                        at === null
                            ? "Enlarge this frame"
                            : `Go to ${at}${frame.label ? ` — ${frame.label}` : ""}`
                    }
                    title={frame.label ?? undefined}
                >
                    <Image src={frame.url} alt="" w={TILE.width} h={TILE.height} fit="cover" />
                    {at !== null && (
                        <span className={classes.time}>
                            {at}
                            {capture && <i className={classes.capture} aria-hidden />}
                        </span>
                    )}
                </UnstyledButton>

                {frame.isCover && (
                    <Badge color="brass" variant="filled" size="xs" className={classes.badge}>
                        Cover
                    </Badge>
                )}

                <Menu position="bottom-end" withinPortal shadow="md">
                    <Menu.Target>
                        <UnstyledButton
                            className={classes.more}
                            aria-label={at === null ? "Frame actions" : `Actions for ${at}`}
                        >
                            <span className={classes.moreDot}>
                                <MoreGlyph />
                            </span>
                        </UnstyledButton>
                    </Menu.Target>
                    <Menu.Dropdown>
                        {coverItems(frame)}
                        <Menu.Item
                            leftSection={<FullscreenGlyph size={16} />}
                            onClick={() => open(frame.artifactId)}
                        >
                            Enlarge
                        </Menu.Item>
                        {frame.discardable && (
                            <Menu.Item
                                leftSection={<PencilGlyph size={16} />}
                                onClick={() => setCaptioning(frame)}
                            >
                                {frame.label ? "Edit caption…" : "Caption…"}
                            </Menu.Item>
                        )}
                        {/* Last and in red. "Discard" rather than "delete": nothing goes to the
                            trash and there is nothing to restore it from. */}
                        {frame.discardable && (
                            <>
                                <Menu.Divider />
                                <Menu.Item
                                    leftSection={<TrashGlyph size={16} />}
                                    color="oxblood"
                                    disabled={busy}
                                    onClick={() =>
                                        removeCapture.mutate({ artifactId: frame.artifactId })
                                    }
                                >
                                    {frame.isCover
                                        ? "Discard — cover goes back to automatic"
                                        : "Discard still"}
                                </Menu.Item>
                            </>
                        )}
                    </Menu.Dropdown>
                </Menu>
            </Box>
        );
    };

    return (
        <>
            {frames.length > 0 ? (
                // A row that scrolls rather than wraps: it is a timeline, not a grid.
                <Group gap="xs" wrap="nowrap" style={{ overflowX: "auto", paddingBottom: 4 }}>
                    {frames.map(tile)}
                </Group>
            ) : (
                <Text size="sm" c="dimmed">
                    No frames yet — the cover is still being made.
                </Text>
            )}

            <FrameLightbox
                frames={frames}
                openId={openId}
                onClose={() => open(null)}
                onOpenId={(artifactId) => setOpenId(artifactId)}
                onSetCover={(artifactId) => setCover.mutate({ artifactId })}
                onDelete={(artifactId) => {
                    removeCapture.mutate({ artifactId });
                    open(null);
                }}
                onSeek={onSeek}
                onRename={rename}
                busy={busy}
            />

            <CaptionDialog frame={captioning} onClose={() => setCaptioning(null)} onSave={rename} />
        </>
    );
};
