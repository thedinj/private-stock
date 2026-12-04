"use client";

import { useState } from "react";
import {
    Alert,
    Button,
    Group,
    Modal,
    Stack,
    Switch,
    Text,
    Textarea,
    TextInput,
} from "@mantine/core";

/** What a view or a playlist is called and what it is for, as the dialog gives them back. */
export interface Named {
    name: string;
    /** Null where nothing was written: no description rather than an empty one. */
    description: string | null;
    pinned: boolean;
}

interface NameDialogProps {
    opened: boolean;
    onClose: () => void;
    title: string;
    /** What it is called now, to edit; a new one starts empty. */
    initial?: { name: string; description: string | null };
    placeholder?: string;
    /** Offer "Pin to the sidebar", on by default: a new collection is nearly always reached for next. */
    withPin?: boolean;
    /** A line under the fields: what saving does. */
    note?: React.ReactNode;
    submitLabel: string;
    loading: boolean;
    /** The server's refusal, shown in place: a name already taken, mostly. */
    error: string | null;
    onSubmit: (named: Named) => void;
}

/**
 * A view's or a playlist's name and description (§14c), for making one and for changing one.
 * The description is the owner's own line under the name, on the library and on Collections:
 * what the list is for, which a name alone cannot always say. Optional, and cleared by emptying.
 */
export const NameDialog: React.FC<NameDialogProps> = (props) => (
    <Modal opened={props.opened} onClose={props.onClose} title={props.title} centered>
        {/* Mounted only while open, so every opening starts from what it is now. */}
        {props.opened && <NameForm {...props} />}
    </Modal>
);

const NameForm: React.FC<NameDialogProps> = ({
    onClose,
    initial,
    placeholder,
    withPin = false,
    note,
    submitLabel,
    loading,
    error,
    onSubmit,
}) => {
    const [name, setName] = useState(initial?.name ?? "");
    const [description, setDescription] = useState(initial?.description ?? "");
    const [pinned, setPinned] = useState(true);

    const submit = () => {
        if (!name.trim()) return;

        onSubmit({
            name: name.trim(),
            description: description.trim() || null,
            pinned,
        });
    };

    return (
        <Stack gap="md">
            <TextInput
                label="Name"
                placeholder={placeholder}
                data-autofocus
                maxLength={200}
                value={name}
                onChange={(event) => setName(event.currentTarget.value)}
                onKeyDown={(event) => event.key === "Enter" && submit()}
            />
            <Textarea
                label="Description"
                description="Optional. Shown under the name, in the library and on Collections."
                autosize
                minRows={2}
                maxRows={6}
                maxLength={1000}
                value={description}
                onChange={(event) => setDescription(event.currentTarget.value)}
            />
            {withPin && (
                <Switch
                    label="Pin to the sidebar"
                    color="brass"
                    checked={pinned}
                    onChange={(event) => setPinned(event.currentTarget.checked)}
                />
            )}
            {error && (
                <Alert color="oxblood" variant="light">
                    {error}
                </Alert>
            )}
            {note && (
                <Text size="xs" c="dimmed">
                    {note}
                </Text>
            )}
            <Group justify="flex-end" gap="sm">
                <Button variant="subtle" color="gray" h={44} onClick={onClose}>
                    Cancel
                </Button>
                <Button
                    color="brass"
                    h={44}
                    loading={loading}
                    disabled={!name.trim()}
                    onClick={submit}
                >
                    {submitLabel}
                </Button>
            </Group>
        </Stack>
    );
};
