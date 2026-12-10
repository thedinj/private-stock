"use client";

import { Button, Modal, Stack, Text } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";

import { TrashConfirm } from "@/components/TrashConfirm";
import { mediaDetailQuery } from "@/lib/api/media";

/**
 * Delete, from the tasting (§14j): the viewer's own dialog, copies and all (§10d), so judging a
 * pour from the stage can bin a dud without leaving it.
 *
 * The tasting holds tiles, not the item's detail, so the detail -- whether its library allows
 * deleting, and where it stands among its copies -- is read when Delete is pressed. Whoever renders
 * this has checked the `delete` scope; a read-only library is said so rather than offered.
 */
export const TastingTrash: React.FC<{
    mediaId: string;
    onClose: () => void;
    onDeleted: (trashed: string[]) => void;
}> = ({ mediaId, onClose, onDeleted }) => {
    const { data } = useQuery(mediaDetailQuery(mediaId));

    if (!data) return null;

    if (!data.deletable) {
        return (
            <Modal opened onClose={onClose} title="Can't delete this one" centered>
                <Stack gap="md">
                    <Text size="sm">
                        Its library is read-only, so nothing in it can be moved to the trash.
                    </Text>
                    <Button color="brass" onClick={onClose} data-autofocus>
                        OK
                    </Button>
                </Stack>
            </Modal>
        );
    }

    return (
        <TrashConfirm
            opened
            onClose={onClose}
            mediaId={data.id}
            title={data.title}
            duplicate={data.duplicate}
            onDeleted={onDeleted}
        />
    );
};
