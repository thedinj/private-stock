"use client";

import Link from "next/link";
import { ActionIcon, Box, Menu } from "@mantine/core";

import type { MediaListItem, ShownTagPicture, Tag } from "@private-stock/core";

import { CheckGlyph, MoreGlyph, OpenGlyph, StillGlyph, TrashGlyph } from "@/components/media/Glyph";
import { useClearTagPicture, useKeepTagPicture } from "@/lib/api/tags";

import { tagPictureOrigin } from "@/lib/tagPictureOrigin";

import { TagPictureArt } from "./TagPictureArt";
import classes from "./TagPictureInset.module.scss";

/**
 * A tag's picture on its own page, beside its name (§6 "A tag's picture").
 *
 * An inset rather than the window behind the name: the window is wide and the picture of a
 * person is a portrait, and stretched across it a face is cropped to a forehead. The window keeps
 * the day's sample from their items; this is who they are.
 *
 * Pressing it opens the item it was taken from, at that moment, for as long as that item exists.
 * Its menu chooses another, keeps an automatic one so no job redraws it, and takes back a picture
 * somebody chose -- the automatic one then shows, if there is one. The Edit panel offers the same
 * beside the name and aliases; here it is one press from the picture itself.
 *
 * A tag with no picture at all shows a stand-in here instead: the cover of the window's item,
 * the same one its browse tile showed. It changes with the seed; the page's picture dialogue,
 * which the menu opens, keeps it when it happens to be right.
 */

type TagPictureInsetProps = {
    tag: Tag;
    /** Opens the page's picture dialogue, which also keeps a stand-in. Absent with nothing in it. */
    onChoose?: () => void;
    onDone?: (message: string) => void;
} & (
    | { picture: ShownTagPicture; standIn?: undefined }
    | { picture?: null; standIn: MediaListItem & { coverUrl: string } }
);

const originHref = (mediaId: string | null, atMs: number | null): string | null =>
    mediaId ? `/media/${encodeURIComponent(mediaId)}${atMs === null ? "" : `?at=${atMs}`}` : null;

export const TagPictureInset: React.FC<TagPictureInsetProps> = ({
    tag,
    picture,
    standIn,
    onChoose,
    onDone,
}) => {
    const clear = useClearTagPicture(tag.id, (next) =>
        onDone?.(
            next ? `${tag.name}'s automatic picture is back` : `${tag.name} has no picture now`
        )
    );
    const keep = useKeepTagPicture(tag.id, () => onDone?.(`Kept ${tag.name}'s picture`));
    // Several people's pictures were not taken in any one place.
    const origin = !picture
        ? originHref(standIn.id, null)
        : picture.source === "carriers"
          ? null
          : originHref(picture.mediaId, picture.atMs);
    const image = picture ? (
        <TagPictureArt picture={picture} size="large" alt={tag.name} />
    ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={standIn.coverUrl} alt={tag.name} decoding="async" />
    );

    return (
        <Box className={classes.inset} data-portrait={tag.kind === "performer" || undefined}>
            {origin ? (
                <Link
                    href={origin}
                    className={classes.picture}
                    title="Open where this was taken"
                    // Lit while the item is on its way (§14, "Waiting").
                    data-open-frame
                >
                    {image}
                </Link>
            ) : (
                <Box className={classes.picture}>{image}</Box>
            )}

            <Menu position="bottom-end" shadow="md" withinPortal>
                <Menu.Target>
                    <ActionIcon
                        variant="filled"
                        color="dark"
                        size="lg"
                        radius="xl"
                        className={classes.more}
                        aria-label={`${tag.name}'s picture`}
                    >
                        <MoreGlyph size={16} />
                    </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                    <Menu.Label>{tagPictureOrigin(tag.kind, picture ?? null)}</Menu.Label>
                    {origin && (
                        <Menu.Item
                            leftSection={<OpenGlyph size={16} />}
                            component={Link}
                            href={origin}
                        >
                            Open where it was taken
                        </Menu.Item>
                    )}
                    {picture?.source === "auto" && (
                        <Menu.Item
                            leftSection={<CheckGlyph size={16} />}
                            disabled={keep.isPending}
                            onClick={() => keep.mutate(undefined)}
                        >
                            Keep this picture
                        </Menu.Item>
                    )}
                    {onChoose && (
                        <Menu.Item leftSection={<StillGlyph size={16} />} onClick={onChoose}>
                            {picture ? "Choose another…" : "Keep or choose a picture…"}
                        </Menu.Item>
                    )}
                    {picture?.source === "user" && (
                        <Menu.Item
                            leftSection={<TrashGlyph size={16} />}
                            color="oxblood"
                            disabled={clear.isPending}
                            onClick={() => clear.mutate(undefined)}
                        >
                            Remove this picture
                        </Menu.Item>
                    )}
                </Menu.Dropdown>
            </Menu>
        </Box>
    );
};
