"use client";

import { useState } from "react";
import { Button, Divider, Drawer, Group, Stack, Text } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";

import { canMakePrivate, type MediaListItem, type Tag, type TagScope } from "@private-stock/core";

import { NukeDialog } from "@/components/clearOut/NukeDialog";
import { UnsavedChangesDialog, useUnsavedChanges } from "@/components/UnsavedChanges";
import { useAuth } from "@/lib/api/AuthProvider";
import { useClearTagPicture, useKeepTagPicture } from "@/lib/api/tags";
import { tagPictureOrigin } from "@/lib/tagPictureOrigin";
import { useCloseOnBack, useStepOnBack } from "@/lib/useCloseOnBack";

import { DeleteTagDialog, MergeTagDialog, PublishTagDialog, TagEditForm } from "./TagDialogs";
import { TagPictureArt } from "./TagPictureArt";
import { TagPicturePicker } from "./TagPicturePicker";
import classes from "./TagEditPanel.module.scss";

/**
 * Everything that changes a tag, in one panel on its page (§6 "The tag page's header").
 *
 * The picture first, which anybody who can see the tag may choose; then its name, aliases and
 * facet, and at the foot the ways it ends, for whoever may change the vocabulary. From the right
 * on a wide screen and from the foot on a phone, so the page it is about stays in sight.
 *
 * What it opens on top -- the picture dialogue, a merge -- takes Escape first and leaves the panel
 * as it was. So does a phone's Back, over the picture dialogue.
 *
 * With something unsaved in the form, every way out but Cancel asks first (`UnsavedChanges`).
 */

interface TagEditPanelProps {
    opened: boolean;
    onClose: () => void;
    tag: Tag;
    scope: TagScope;
    /** Whether this viewer may change the vocabulary this tag is in. */
    curator: boolean;
    /** The picture shown while the tag has none. */
    standIn: (MediaListItem & { coverUrl: string }) | null;
    /** What the picture dialogue has to offer. */
    faces: boolean;
    photos: boolean;
    videos: boolean;
    onDone: (message: string) => void;
    /** After a delete or a merge, when there is no tag here any more. */
    onGone: (into?: string) => void;
}

type Child = "picture" | "merge" | "delete" | "publish" | "nuke";

const PictureSection: React.FC<{
    tag: Tag;
    standIn: TagEditPanelProps["standIn"];
    /** Absent when the picture dialogue would have nothing in it. */
    onChoose?: () => void;
    onDone: (message: string) => void;
}> = ({ tag, standIn, onChoose, onDone }) => {
    const { picture } = tag;
    const clear = useClearTagPicture(tag.id, (next) =>
        onDone(next ? `${tag.name}'s automatic picture is back` : `${tag.name} has no picture now`)
    );
    const keep = useKeepTagPicture(tag.id, () => onDone(`Kept ${tag.name}'s picture`));
    const origin =
        picture || standIn ? tagPictureOrigin(tag.kind, picture ?? null) : "No picture yet";

    return (
        <Group gap="md" wrap="nowrap" align="flex-start">
            {picture ? (
                <TagPictureArt
                    picture={picture}
                    size="large"
                    className={classes.picture}
                    portrait={tag.kind === "performer"}
                />
            ) : (
                standIn && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={standIn.coverUrl}
                        alt=""
                        className={classes.picture}
                        data-portrait={tag.kind === "performer" || undefined}
                    />
                )
            )}
            <Stack gap="xs" align="flex-start">
                <Text size="sm" c="dimmed">
                    {origin}
                </Text>
                {onChoose && (
                    <Button variant="default" onClick={onChoose}>
                        {picture ? "Choose another…" : "Choose a picture…"}
                    </Button>
                )}
                {picture?.source === "auto" && (
                    <Button
                        variant="default"
                        loading={keep.isPending}
                        onClick={() => keep.mutate(undefined)}
                    >
                        Keep this picture
                    </Button>
                )}
                {picture?.source === "user" && (
                    <Button
                        variant="subtle"
                        color="oxblood"
                        loading={clear.isPending}
                        onClick={() => clear.mutate(undefined)}
                    >
                        Remove this picture
                    </Button>
                )}
            </Stack>
        </Group>
    );
};

export const TagEditPanel: React.FC<TagEditPanelProps> = ({
    opened,
    onClose,
    tag,
    scope,
    curator,
    standIn,
    faces,
    photos,
    videos,
    onDone,
    onGone,
}) => {
    const phone = useMediaQuery("(max-width: 48em)") ?? false;
    const { hasScope } = useAuth();
    const [child, setChild] = useState<Child | null>(null);
    // Clearing out a performer (§10j): a public one, by somebody who may both administer and
    // delete. It reaches their items, not the tag, which stays whatever happens.
    const nukes =
        tag.kind === "performer" && scope === "public" && hasScope("admin") && hasScope("delete");
    const makePrivate = canMakePrivate(tag) && (
        <Button variant="default" onClick={() => setChild("publish")}>
            Make private…
        </Button>
    );
    const closeChild = () => setChild(null);
    const unsaved = useUnsavedChanges(() => {
        closeChild();
        onClose();
    });
    const askFirst = () => {
        closeChild();
        unsaved.tryClose();
    };
    const shared = { tag, scope, onClose: closeChild, onDone };

    useCloseOnBack(opened && phone, unsaved.leave);
    // Unsaved changes are a step of their own, so Back asks about them with the panel still open,
    // and Back again returns to them.
    useStepOnBack(opened && phone && unsaved.dirty && !unsaved.asking, askFirst);
    useStepOnBack(opened && phone && unsaved.asking, unsaved.keepEditing);
    // The picture dialogue only. A delete or a merge leaves the page as it closes, and taking a step's
    // history entry off in the same moment would undo that navigation.
    useStepOnBack(opened && phone && child === "picture", closeChild);

    return (
        <>
            <Drawer
                opened={opened}
                onClose={askFirst}
                // Escape belongs to what is open on top.
                closeOnEscape={child === null && !unsaved.asking}
                position={phone ? "bottom" : "right"}
                size={phone ? "88%" : 420}
                styles={{ body: { paddingTop: "var(--mantine-spacing-md)" } }}
                title={curator ? "Edit tag" : "Picture"}
            >
                <Stack gap="lg">
                    <PictureSection
                        tag={tag}
                        standIn={standIn}
                        onChoose={faces || photos || videos ? () => setChild("picture") : undefined}
                        onDone={onDone}
                    />

                    {curator && (
                        <>
                            <Divider />
                            <TagEditForm
                                tag={tag}
                                scope={scope}
                                onClose={unsaved.leave}
                                onDirty={unsaved.setDirty}
                                onDone={onDone}
                                // On a phone it would raise the keyboard over the picture.
                                focusName={!phone}
                            />
                            <Divider />
                            <Group gap="xs">
                                <Button variant="default" onClick={() => setChild("merge")}>
                                    Merge…
                                </Button>
                                {/* The owner's, never an administrator's (§6). */}
                                {scope === "private" && (
                                    <Button variant="default" onClick={() => setChild("publish")}>
                                        Publish…
                                    </Button>
                                )}
                                {makePrivate}
                                {nukes && (
                                    <Button
                                        variant="subtle"
                                        color="oxblood"
                                        ml="auto"
                                        onClick={() => setChild("nuke")}
                                    >
                                        Nuke…
                                    </Button>
                                )}
                                <Button
                                    variant="subtle"
                                    color="oxblood"
                                    ml={nukes ? undefined : "auto"}
                                    onClick={() => setChild("delete")}
                                >
                                    Delete…
                                </Button>
                            </Group>
                        </>
                    )}
                    {/* Its coiner's, who need not be a curator. */}
                    {!curator && makePrivate && (
                        <>
                            <Divider />
                            <Group>{makePrivate}</Group>
                        </>
                    )}
                </Stack>
            </Drawer>

            <UnsavedChangesDialog unsaved={unsaved} name={tag.name} />

            {/* The one place a picture is chosen (§6 "A tag's picture"): their faces, their
                photos or their videos, largest first, or the stand-in, kept. */}
            <TagPicturePicker
                opened={child === "picture"}
                onClose={closeChild}
                tag={tag}
                faces={faces}
                standIn={standIn}
                photos={photos}
                videos={videos}
            />
            <MergeTagDialog {...shared} opened={child === "merge"} onGone={onGone} />
            <DeleteTagDialog
                tag={tag}
                opened={child === "delete"}
                onClose={closeChild}
                onDone={onDone}
                onGone={onGone}
            />
            <PublishTagDialog {...shared} opened={child === "publish"} onGone={onGone} />
            {nukes && <NukeDialog tagId={child === "nuke" ? tag.id : null} onClose={closeChild} />}
        </>
    );
};
