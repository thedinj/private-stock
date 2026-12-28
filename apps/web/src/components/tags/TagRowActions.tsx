"use client";

import { useState } from "react";
import Link from "next/link";
import { ActionIcon, Button, Group, Menu, Modal } from "@mantine/core";

import { canMakePrivate, isDescribedKind, type Tag, type TagScope } from "@private-stock/core";

import {
    KeywordGlyph,
    LibraryGlyph,
    LockGlyph,
    MergeGlyph,
    MoreGlyph,
    PencilGlyph,
    PeopleGlyph,
    TrashGlyph,
} from "@/components/media/Glyph";
import { UnsavedChangesDialog, useUnsavedChanges } from "@/components/UnsavedChanges";
import { useAuth } from "@/lib/api/AuthProvider";
import touch from "@/components/touchTargets.module.scss";

import { TagKeywordDialog } from "./TagKeywordEditor";
import {
    DeleteTagDialog,
    MergeTagDialog,
    NameThemDialog,
    PublishTagDialog,
    TagEditForm,
} from "./TagDialogs";

/**
 * The retroactive half of tag management (§6).
 *
 * What each opens is `TagDialogs`, shared with the edit panel on the tag's own page
 * (`TagEditPanel`).
 *
 * **Make private is the coiner's alone**, and offered to them even when somebody else has used the
 * keyword: the dialogue then says how much, in numbers, and refuses (`PublishTagDialog`).
 */

interface TagRowActionsProps {
    tag: Tag;
    onDone: (message: string) => void;
    /**
     * Buttons in a table row, or one ⋯ menu where the row is a picture rather than a line of
     * text (the browse pages). The dialogues are the same either way.
     */
    variant?: "buttons" | "menu";
}

export const TagRowActions: React.FC<TagRowActionsProps> = ({
    tag,
    onDone,
    variant = "buttons",
}) => {
    const { hasScope } = useAuth();
    const scope: TagScope = tag.private ? "private" : "public";
    /** Your own tag is yours to change; the library's, an administrator's (§6). */
    const curator = tag.private || hasScope("admin");
    const withdrawable = canMakePrivate(tag);
    const [dialog, setDialog] = useState<
        "name" | "rename" | "merge" | "delete" | "publish" | "keywords" | null
    >(null);
    const close = () => setDialog(null);
    const unsaved = useUnsavedChanges(close);
    const shared = { tag, scope, onClose: close, onDone };

    return (
        <>
            {variant === "menu" ? (
                <Menu position="bottom-end" withinPortal>
                    <Menu.Target>
                        <ActionIcon
                            className={touch.icon}
                            variant="subtle"
                            color="gray"
                            size="lg"
                            aria-label={`Actions for ${tag.name}`}
                        >
                            <MoreGlyph size={18} />
                        </ActionIcon>
                    </Menu.Target>
                    <Menu.Dropdown>
                        <Menu.Item
                            leftSection={<LibraryGlyph size={16} />}
                            component={Link}
                            href={`/?view=grid&tags=${tag.id}`}
                        >
                            Open in library
                        </Menu.Item>
                        {/* Anybody's to do, as tagging an item is. */}
                        {isDescribedKind(tag.kind) && (
                            <Menu.Item
                                leftSection={<KeywordGlyph size={16} />}
                                onClick={() => setDialog("keywords")}
                            >
                                Keywords…
                            </Menu.Item>
                        )}
                        {curator && tag.unnamed && (
                            <Menu.Item
                                leftSection={<PeopleGlyph size={16} />}
                                onClick={() => setDialog("name")}
                            >
                                Name them…
                            </Menu.Item>
                        )}
                        {curator && (
                            <Menu.Item
                                leftSection={<PencilGlyph size={16} />}
                                onClick={() => setDialog("rename")}
                            >
                                Edit…
                            </Menu.Item>
                        )}
                        {curator && (
                            <Menu.Item
                                leftSection={<MergeGlyph size={16} />}
                                onClick={() => setDialog("merge")}
                            >
                                Merge…
                            </Menu.Item>
                        )}
                        {scope === "private" && (
                            <Menu.Item
                                leftSection={<PeopleGlyph size={16} />}
                                onClick={() => setDialog("publish")}
                            >
                                Publish…
                            </Menu.Item>
                        )}
                        {withdrawable && (
                            <Menu.Item
                                leftSection={<LockGlyph size={16} />}
                                onClick={() => setDialog("publish")}
                            >
                                Make private…
                            </Menu.Item>
                        )}
                        {curator && (
                            <Menu.Item
                                leftSection={<TrashGlyph size={16} />}
                                color="oxblood"
                                onClick={() => setDialog("delete")}
                            >
                                Delete…
                            </Menu.Item>
                        )}
                    </Menu.Dropdown>
                </Menu>
            ) : (
                <Group gap={4} wrap="nowrap" justify="flex-end">
                    {curator && (
                        <>
                            <Button size="xs" variant="subtle" onClick={() => setDialog("rename")}>
                                Edit
                            </Button>
                            {/* Offered on every row now the targets are searched rather than
                            taken from the page: whether this facet holds anything else to
                            merge into is the dialogue's question to answer, and one query per
                            row of the table to find out in advance is not worth it. */}
                            <Button size="xs" variant="subtle" onClick={() => setDialog("merge")}>
                                Merge
                            </Button>
                        </>
                    )}

                    {/* Publishing is the owner's, never an administrator's: moving somebody's
                    private tag into the library is a decision about their collection (§6). */}
                    {scope === "private" && (
                        <Button size="xs" variant="subtle" onClick={() => setDialog("publish")}>
                            Publish
                        </Button>
                    )}
                    {withdrawable && (
                        <Button size="xs" variant="subtle" onClick={() => setDialog("publish")}>
                            Make private
                        </Button>
                    )}

                    {curator && (
                        <Button
                            size="xs"
                            variant="subtle"
                            color="oxblood"
                            onClick={() => setDialog("delete")}
                        >
                            Delete
                        </Button>
                    )}
                </Group>
            )}

            <Modal
                opened={dialog === "rename"}
                onClose={unsaved.tryClose}
                // Escape belongs to what is open on top.
                closeOnEscape={!unsaved.asking}
                title="Edit tag"
                centered
            >
                <TagEditForm {...shared} onClose={unsaved.leave} onDirty={unsaved.setDirty} />
            </Modal>
            <UnsavedChangesDialog unsaved={unsaved} name={tag.name} />
            {tag.unnamed && (
                <NameThemDialog
                    tag={tag}
                    opened={dialog === "name"}
                    onClose={close}
                    onDone={onDone}
                />
            )}
            <MergeTagDialog {...shared} opened={dialog === "merge"} />
            <DeleteTagDialog
                tag={tag}
                onClose={close}
                onDone={onDone}
                opened={dialog === "delete"}
            />
            <PublishTagDialog {...shared} opened={dialog === "publish"} />
            {isDescribedKind(tag.kind) && dialog === "keywords" && (
                <TagKeywordDialog
                    kind={tag.kind}
                    tagIds={[tag.id]}
                    name={tag.name}
                    opened
                    onClose={close}
                />
            )}
        </>
    );
};
