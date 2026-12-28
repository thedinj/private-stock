"use client";

import { useState } from "react";
import { Button, Group, Modal, Stack, Text } from "@mantine/core";

/**
 * Asking before a form that saves on a button is closed with something unsaved in it (§6 "The tag
 * page's header").
 *
 * Only when there is something to lose: an untouched form still closes on a press outside it. A
 * form's own Cancel says what it does, so it goes to `leave` and is not asked about.
 */

interface UnsavedChanges {
    /** For the form to say whether it holds anything unsaved. */
    setDirty: (dirty: boolean) => void;
    dirty: boolean;
    asking: boolean;
    /** Closes, or asks first: for Escape, the ×, Back and a press outside. */
    tryClose: () => void;
    /** Closes whatever is unsaved: for Cancel, and after a save. */
    leave: () => void;
    keepEditing: () => void;
}

export const useUnsavedChanges = (onClose: () => void): UnsavedChanges => {
    const [dirty, setDirty] = useState(false);
    const [asking, setAsking] = useState(false);
    const leave = () => {
        setAsking(false);
        onClose();
    };

    return {
        setDirty,
        dirty,
        asking,
        tryClose: () => (dirty ? setAsking(true) : leave()),
        leave,
        keepEditing: () => setAsking(false),
    };
};

/** Rendered after the overlay it guards, so it opens on top. */
export const UnsavedChangesDialog: React.FC<{ unsaved: UnsavedChanges; name: string }> = ({
    unsaved,
    name,
}) => (
    <Modal
        opened={unsaved.asking}
        onClose={unsaved.keepEditing}
        title="Unsaved changes"
        size="sm"
        centered
    >
        <Stack gap="md">
            <Text size="sm" style={{ overflowWrap: "anywhere" }}>
                Your changes to {name} have not been saved.
            </Text>
            <Group justify="flex-end">
                <Button variant="subtle" color="oxblood" onClick={unsaved.leave}>
                    Discard changes
                </Button>
                <Button data-autofocus onClick={unsaved.keepEditing}>
                    Keep editing
                </Button>
            </Group>
        </Stack>
    </Modal>
);
