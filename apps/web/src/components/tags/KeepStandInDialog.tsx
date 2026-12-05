"use client";

import { Button, Group, Loader, Modal, Stack, Text } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { useQuery } from "@tanstack/react-query";

import type { MediaListItem } from "@private-stock/core";

import { LoadFailed } from "@/components/LoadFailed";
import { mediaDetailQuery } from "@/lib/api/media";
import { useCloseOnBack } from "@/lib/useCloseOnBack";

import { TagPictureDialog } from "./TagPictureDialog";

/**
 * Keeping a stand-in as a tag's picture (§6 "A tag's picture"): the framing dialogue at the
 * moment an item's cover was taken from. Framing rather than a straight copy, because a cover is
 * 16:9 and a performer's picture a portrait.
 *
 * A list item does not say where its cover came from; its detail does, in the same request and
 * cache the item's page uses. A photograph is its own moment and needs nothing.
 */

interface KeepStandInDialogProps {
    item: MediaListItem;
    tag: { id: string; name: string; kind: string };
    onClose: () => void;
    /** Back to where it was opened from, when that is a list to choose again from. */
    onBack?: () => void;
    onDone?: (message: string) => void;
}

export const KeepStandInDialog: React.FC<KeepStandInDialogProps> = ({
    item,
    tag,
    onClose,
    onBack,
    onDone,
}) => {
    const video = item.kind === "video";
    const narrow = useMediaQuery("(max-width: 48em)", undefined, {
        getInitialValueInEffect: false,
    });
    const { data, isLoading, error, refetch } = useQuery({
        ...mediaDetailQuery(item.id),
        enabled: video,
    });
    // Undefined while it is not known yet, or for a video whose cover has no moment.
    const atMs = video ? (data?.frames.find((frame) => frame.isCover)?.atMs ?? undefined) : null;

    // Opened from a tile's menu, Back closes it; from the picker, the picker's step is undone.
    useCloseOnBack(true, onClose);

    if (atMs !== undefined) {
        return (
            <TagPictureDialog
                opened
                onClose={onClose}
                onBack={onBack}
                tag={tag}
                mediaId={item.id}
                atMs={atMs}
                onDone={onDone}
            />
        );
    }

    return (
        <Modal
            opened
            onClose={onClose}
            title={`Picture for ${tag.name}`}
            centered={!narrow}
            fullScreen={narrow}
        >
            <Stack gap="md">
                {error ? (
                    <LoadFailed error={error} what="the item" onRetry={() => void refetch()} />
                ) : isLoading ? (
                    <Loader size="sm" color="brass" />
                ) : (
                    <Text size="sm" c="dimmed">
                        This cover has no moment to frame. Choose a picture from one of {tag.name}
                        &rsquo;s photos or videos instead.
                    </Text>
                )}
                {onBack && (
                    <Group>
                        <Button variant="default" h={44} onClick={onBack}>
                            ← Back
                        </Button>
                    </Group>
                )}
            </Stack>
        </Modal>
    );
};
