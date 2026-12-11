import Link from "next/link";
import { Box } from "@mantine/core";

import type { MediaListItem, Tag, TagPicture } from "@private-stock/core";

import classes from "./TagPictureInset.module.scss";

/**
 * A tag's picture on its own page, beside its name (§6 "A tag's picture").
 *
 * An inset rather than the window behind the name: the window is wide and the picture of a
 * person is a portrait, and stretched across it a face is cropped to a forehead. The window keeps
 * the day's sample from their items; this is who they are.
 *
 * Pressing it opens the item it was taken from, at that moment, for as long as that item exists.
 * Changing it is the page's Edit (`TagEditPanel`).
 *
 * A tag with no picture at all shows a stand-in here instead: the cover of the window's item,
 * the same one its browse tile showed.
 */

type TagPictureInsetProps = { tag: Tag } & (
    | { picture: TagPicture; standIn?: undefined }
    | { picture?: null; standIn: MediaListItem & { coverUrl: string } }
);

const originHref = (mediaId: string | null, atMs: number | null): string | null =>
    mediaId ? `/media/${encodeURIComponent(mediaId)}${atMs === null ? "" : `?at=${atMs}`}` : null;

export const TagPictureInset: React.FC<TagPictureInsetProps> = ({ tag, picture, standIn }) => {
    const origin = picture
        ? originHref(picture.mediaId, picture.atMs)
        : originHref(standIn.id, null);
    const image = (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={picture ? picture.url : standIn.coverUrl} alt={tag.name} decoding="async" />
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
        </Box>
    );
};
