"use client";

import { useState } from "react";
import { Alert, Button, Group, Modal, Paper, Stack, Text } from "@mantine/core";

import {
    allowsPrivate,
    isDescribedKind,
    type Tag,
    type TagSelectionChange,
} from "@private-stock/core";

import barClasses from "@/components/library/SelectionBar.module.scss";
import { HoldBottomBar } from "@/components/shell/HoldBottomBar";
import { useAuth } from "@/lib/api/AuthProvider";
import { useChangeTagSelection, useTagSelectionItems } from "@/lib/api/tags";
import { facetLabel, facetLabelPlural } from "@/lib/facetLabels";

import { TagKeywordDialog } from "./TagKeywordEditor";

/**
 * What to do with the tags ticked in the table (§6 "Tidying the vocabulary"): publish or delete
 * them, or put keywords on performers and sources. The library's own bar.
 *
 * Publish and Delete take those of the ticked the viewer may do it to, and say how many that is:
 * a shared keyword ticked among private ones is not a reason to refuse the rest. Merging several
 * is left out on purpose; one at a time is on each row's menu.
 */

type Action = TagSelectionChange["action"];

const counted = (count: number, one: string, many: string): string =>
    `${count.toLocaleString()} ${count === 1 ? one : many}`;

const items = (count: number): string => counted(count, "item", "items");

/** Names enough to recognise the selection by. */
const NAMED = 5;

const ChangeDialog: React.FC<{
    action: Action;
    kind: string;
    tags: Tag[];
    onClose: () => void;
    onDone: (message: string) => void;
}> = ({ action, kind, tags, onClose, onDone }) => {
    const tagIds = tags.map((tag) => tag.id);
    const carried = useTagSelectionItems(tagIds, true);
    const nouns = [facetLabel(kind).toLowerCase(), facetLabelPlural(kind).toLowerCase()] as const;
    const publishing = action === "publish";
    const change = useChangeTagSelection((result) => {
        const dropped = result.aliasesDropped ?? 0;

        onDone(
            `${publishing ? "Published" : "Deleted"} ${counted(result.tags, ...nouns)}${
                result.affected === 0
                    ? ""
                    : ` — ${publishing ? "on" : "removed from"} ${items(result.affected)}`
            }${
                dropped > 0
                    ? `; ${counted(dropped, "alias was", "aliases were")} already in use there and stayed behind`
                    : ""
            }`
        );
    });
    const more = tags.length - NAMED;
    const on = carried.data ? items(carried.data.items) : "every item";
    const elsewhere = allowsPrivate(kind) ? "clips, performers and sources" : "clips";
    const sentence = publishing
        ? `Everyone will see them, on ${on} you have put them on.`
        : carried.data?.items === 0
          ? "They are on no items."
          : `They come off ${on}, and off any ${elsewhere}.`;

    return (
        <Modal
            opened
            onClose={onClose}
            title={`${publishing ? "Publish" : "Delete"} ${counted(tags.length, ...nouns)}?`}
            centered
        >
            <Stack gap="md">
                <Text size="sm" style={{ overflowWrap: "anywhere" }}>
                    <strong>
                        {tags
                            .slice(0, NAMED)
                            .map((tag) => tag.name)
                            .join(", ")}
                    </strong>
                    {more > 0 && ` and ${more.toLocaleString()} more`}
                </Text>
                <Text size="sm">{sentence}</Text>
                <Alert variant="light" color="brass">
                    {publishing
                        ? `Where a shared ${nouns[0]} already has the same name, yours joins it.`
                        : "This cannot be undone. The items themselves are untouched."}
                </Alert>

                {change.isError && (
                    <Alert color="oxblood" variant="light">
                        {change.error.message}
                    </Alert>
                )}

                <Group justify="flex-end">
                    <Button variant="default" onClick={onClose}>
                        {publishing ? "Cancel" : "Keep them"}
                    </Button>
                    <Button
                        color={publishing ? undefined : "oxblood"}
                        loading={change.isPending}
                        onClick={() => change.mutate({ action, tagIds })}
                    >
                        {publishing ? "Publish" : "Delete"}
                    </Button>
                </Group>
            </Stack>
        </Modal>
    );
};

export const TagSelectionBar: React.FC<{
    kind: string;
    tags: Tag[];
    onClear: () => void;
    onDone: (message: string) => void;
}> = ({ kind, tags, onClear, onDone }) => {
    const { hasScope } = useAuth();
    const [open, setOpen] = useState<Action | "keywords" | null>(null);
    const close = () => setOpen(null);
    const noun = (tags.length === 1 ? facetLabel(kind) : facetLabelPlural(kind)).toLowerCase();

    const own = tags.filter((tag) => tag.private);
    const deletable = hasScope("admin") ? tags : own;
    /** The number only where it is not all of them. */
    const label = (verb: string, of: Tag[]) =>
        of.length === tags.length ? `${verb}…` : `${verb} ${of.length.toLocaleString()}…`;

    return (
        <Paper className={barClasses.bar} shadow="md" radius="md" withBorder>
            <HoldBottomBar />
            <Group gap="sm" justify="center">
                <Text size="sm" fw={500}>
                    {tags.length.toLocaleString()} {noun}
                </Text>
                {isDescribedKind(kind) && (
                    <Button size="sm" color="brass" onClick={() => setOpen("keywords")}>
                        Keywords…
                    </Button>
                )}
                {own.length > 0 && (
                    <Button size="sm" color="brass" onClick={() => setOpen("publish")}>
                        {label("Publish", own)}
                    </Button>
                )}
                {deletable.length > 0 && (
                    <Button
                        size="sm"
                        variant="light"
                        color="oxblood"
                        onClick={() => setOpen("delete")}
                    >
                        {label("Delete", deletable)}
                    </Button>
                )}
                {!isDescribedKind(kind) && deletable.length === 0 && (
                    <Text size="sm" c="dimmed">
                        An administrator looks after the shared ones
                    </Text>
                )}
                <Button size="sm" variant="subtle" color="gray" onClick={onClear}>
                    Clear
                </Button>
            </Group>
            {open === "keywords" && isDescribedKind(kind) && (
                <TagKeywordDialog
                    kind={kind}
                    tagIds={tags.map((tag) => tag.id)}
                    opened
                    onClose={close}
                />
            )}
            {(open === "publish" || open === "delete") && (
                <ChangeDialog
                    action={open}
                    kind={kind}
                    tags={open === "publish" ? own : deletable}
                    onClose={close}
                    onDone={(message) => {
                        close();
                        onClear();
                        onDone(message);
                    }}
                />
            )}
        </Paper>
    );
};
