"use client";

import { useRef, useState } from "react";
import { ActionIcon, Button, Popover, Text } from "@mantine/core";
import { useMutation } from "@tanstack/react-query";

import type { ClosestFrame, MediaKind } from "@private-stock/core";

import { ClosestFrameGlyph } from "@/components/media/Glyph";
import { ApiError, api } from "@/lib/api/client";
import { TOUCH_TARGET } from "@/theme";

/**
 * "Closest frame" (§5e "The jump and the neighbourhood"): one press opens the single best match
 * for the moment on screen, in another item, at its moment.
 *
 * Remembers where this visit has jumped and asks the server to skip those, so a second press
 * walks on instead of going back -- the nearest frame to B is usually in A. Kept for as long as
 * the viewer is open: stepping replaces the item but keeps the page, and this with it.
 *
 * A mutation rather than a query: it is asked once per press and never cached, since the same
 * moment asked again with more skipped is a different answer.
 */

interface Props {
    mediaId: string;
    kind: MediaKind;
    /** The playhead, in ms, read at the press. */
    positionRef: React.RefObject<number>;
    iconOnly: boolean;
    onJump: (target: NonNullable<ClosestFrame["match"]>) => void;
}

/** How long a "nothing to jump to" note stays up. */
const NOTE_MS = 3_500;

export const ClosestFrameButton: React.FC<Props> = ({
    mediaId,
    kind,
    positionRef,
    iconOnly,
    onJump,
}) => {
    const visited = useRef<Set<string>>(new Set());
    const [note, setNote] = useState<string | null>(null);
    const noteTimer = useRef<number | null>(null);

    const say = (message: string) => {
        setNote(message);
        if (noteTimer.current !== null) window.clearTimeout(noteTimer.current);
        noteTimer.current = window.setTimeout(() => setNote(null), NOTE_MS);
    };

    const find = useMutation({
        mutationFn: () => {
            visited.current.add(mediaId);
            const params = new URLSearchParams({ skip: [...visited.current].join(",") });

            if (kind === "video") params.set("at", String(Math.round(positionRef.current ?? 0)));

            return api<ClosestFrame>(`/api/media/${mediaId}/closest?${params.toString()}`);
        },
        onSuccess: ({ match }) => {
            if (match === null) {
                say("Nothing else looks like this that you haven't jumped to already.");
                return;
            }

            visited.current.add(match.id);
            setNote(null);
            onJump(match);
        },
        onError: (error) =>
            say(
                error instanceof ApiError
                    ? error.displayMessage
                    : "The jump didn't work. Try again."
            ),
    });

    const press = () => {
        if (!find.isPending) find.mutate();
    };
    const label = "Closest frame";
    const title = "Jump to the frame most like this one, in another video";

    return (
        <Popover opened={note !== null} position="top" withArrow shadow="md" width={240}>
            <Popover.Target>
                {iconOnly ? (
                    <ActionIcon
                        variant="subtle"
                        color="gray"
                        size={TOUCH_TARGET}
                        onClick={press}
                        loading={find.isPending}
                        aria-label={label}
                        title={title}
                    >
                        <ClosestFrameGlyph size={20} />
                    </ActionIcon>
                ) : (
                    <Button
                        variant="default"
                        onClick={press}
                        loading={find.isPending}
                        leftSection={<ClosestFrameGlyph size={16} />}
                        title={title}
                    >
                        {label}
                    </Button>
                )}
            </Popover.Target>
            <Popover.Dropdown>
                <Text size="sm">{note}</Text>
            </Popover.Dropdown>
        </Popover>
    );
};
