"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader, Menu, Text, UnstyledButton } from "@mantine/core";

import type { ShownTagPicture } from "@private-stock/core";

import type { ItemTagChip as Chip } from "@/lib/api/itemTags";
import {
    CloseGlyph,
    GlobeGlyph,
    KeywordGlyph,
    LibraryGlyph,
    NobodyGlyph,
    StillGlyph,
} from "@/components/media/Glyph";

import { SharedMark } from "./SharedMark";
import { TagKindGlyph } from "./TagKindGlyph";
import { PeekAction, TagPeek } from "./TagPeek";
import { TagPictureArt } from "./TagPictureArt";
import { TagPictureDialog } from "./TagPictureDialog";
import { useWebSearchAvailable, WebSearchDialog } from "./WebSearch";
import classes from "./ItemTagChip.module.scss";

/**
 * One tag on an item, as something to follow as well as something to take off (§5b).
 *
 * Mantine's `TagsInput` drew these as pills whose only gesture was ×, so the tags on an item
 * were a dead end: seeing "Jane Doe" on one video gave no way to the rest of hers. The name is
 * now the way in and × is a target of its own, so a tap meant to explore cannot delete.
 *
 * **A tag with a picture is a tile** (§6 "A tag's picture", redrawn 2026-12-10): the browse
 * page's tile at item scale. The picture is the whole card -- a performer's 4:5 portrait, a
 * source's or keyword's 16:9 frame -- with the name on a scrim across its foot. An item carries
 * about one tag of each facet, so it can afford the room; the old card put an 88-pixel picture
 * beside a name and spent most of itself on empty brass.
 *
 * - **Pressing it opens the tag's page.** Everything else is in the tag's peek card (§6 "A
 *   tag's peek card"), over the tile after a resting pointer or a long press, with what only
 *   makes sense on this item under "On this item": their face, this frame as their picture,
 *   and taking the tag off.
 * - **× sits on the picture's corner**, shown on hover or focus, always on a touch screen.
 * - **Their face in this item** (`face`) is a cameo in the other corner, ringed brass when it is
 *   settled and dashed while it waits for a yes, with where it was seen under the name; the
 *   cameo's own menu says whether it is them (§5f "People in this item").
 *
 * A tag without a picture is still a chip, a name and a ×, whose name opens a menu: the clip
 * editors draw them so, and a picture-less tag is otherwise only one still being saved, which
 * has no tag id yet and so goes nowhere -- a link to a tag that may yet fail to be created would
 * be a link to a 404.
 *
 * **A keyword on the item page is a slip** (`slip`, §14b): its picture small, its name beside it,
 * at the height of a line. An item has one or two sources and any number of keywords, and a tile
 * each put one on every row of its column.
 *
 * **A performer's × asks how** (§5f "People in this item"): "Remove tag" only takes it off, and
 * the faces may suggest them again; "Not them" also says they are not in it, so nothing puts them
 * back.
 */

/** The moment of the item on screen, for "use this as their picture". */
export interface ItemMoment {
    mediaId: string;
    kind: "video" | "image";
    /** Where the playhead is now, in milliseconds; null for a photograph. */
    atMs: () => number | null;
}

/** Their face in the item, on a performer's tile. */
export interface TileFace {
    /** The face itself, in the tile's corner: a control of its own. */
    cameo: React.ReactNode;
    /** Where it was seen, under the name. */
    caption: string;
    /** Play from it, for the peek card's "Go to their face"; absent for a photograph. */
    seek?: () => void;
    /** The moment, beside that action. */
    at?: string;
}

interface ItemTagChipProps {
    chip: Chip;
    /** `notThem` is the choice `removeChoice` offers; absent, the server's default. */
    onRemove: (chip: Chip, notThem?: boolean) => void;
    /** Ask "Remove tag" or "Not them" rather than taking it off at once: a performer's. */
    removeChoice?: boolean;
    /** Their face in the item; a chip with one is drawn as a tile. */
    face?: TileFace | null;
    /**
     * A tile whatever it has: a performer's, so every one on an item is the same size (§6 "A
     * tag's picture"), or any tag beside others that are tiles. Without a picture yet -- the
     * pass that draws one is minutes behind a new performer -- the facet's glyph holds its place.
     */
    card?: boolean;
    /** One line high, its picture small beside its name: a keyword on the item page. */
    slip?: boolean;
    /** The tag's facet, which decides the picture's shape. */
    kind: string;
    picture?: ShownTagPicture | null;
    moment?: ItemMoment;
}

const REMOVE_HINT = "Only take it off. Their face may be suggested again.";
const NOT_THEM_HINT = "They are not in this item: never suggest or tag them on it again.";

export const ItemTagChip: React.FC<ItemTagChipProps> = ({
    chip,
    onRemove,
    removeChoice,
    face,
    card,
    slip,
    kind,
    picture,
    moment,
}) => {
    const { name, tagId, pending, source, unnamed } = chip;
    const [framing, setFraming] = useState<number | null | undefined>(undefined);

    const [searching, setSearching] = useState(false);
    const searchable = useWebSearchAvailable(kind) && !unnamed;

    const frameLabel =
        moment?.kind === "video"
            ? "Use this frame as their picture…"
            : "Use this photo as their picture…";

    // A chip's menu: a chip has no picture to hover, so its name opens this instead.
    const menu = (target: React.ReactNode) => (
        <Menu position="bottom-start" shadow="md" withinPortal>
            <Menu.Target>{target}</Menu.Target>
            <Menu.Dropdown>
                {/* The menu opens over the box below, so it says which tag it is for. */}
                <Menu.Label>{name}</Menu.Label>
                <Menu.Item
                    leftSection={<LibraryGlyph size={16} />}
                    component={Link}
                    href={`/?${new URLSearchParams({ view: "grid", tags: tagId ?? "" })}`}
                >
                    Show in library
                </Menu.Item>
                <Menu.Item
                    leftSection={<KeywordGlyph size={16} />}
                    component={Link}
                    href={`/tags/${encodeURIComponent(tagId ?? "")}`}
                >
                    Tag page
                </Menu.Item>
                {searchable && (
                    <Menu.Item
                        leftSection={<GlobeGlyph size={16} />}
                        onClick={() => setSearching(true)}
                    >
                        Search the web…
                    </Menu.Item>
                )}
                {moment && (
                    <Menu.Item
                        leftSection={<StillGlyph size={16} />}
                        onClick={() => setFraming(moment.atMs())}
                    >
                        {frameLabel}
                    </Menu.Item>
                )}
            </Menu.Dropdown>
        </Menu>
    );

    const removeControl = (className: string, glyph: number) =>
        pending ? (
            <span className={className} aria-label="Saving">
                <Loader size={glyph} color="brass" />
            </span>
        ) : removeChoice ? (
            <Menu position="bottom-end" shadow="md" withinPortal>
                <Menu.Target>
                    <UnstyledButton className={className} aria-label={`Remove ${name}…`}>
                        <CloseGlyph size={glyph} />
                    </UnstyledButton>
                </Menu.Target>
                <Menu.Dropdown maw={280}>
                    <Menu.Label>{name}</Menu.Label>
                    <Menu.Item
                        leftSection={<CloseGlyph size={16} />}
                        onClick={() => onRemove(chip, false)}
                    >
                        Remove tag
                        <Text size="xs" c="dimmed">
                            {REMOVE_HINT}
                        </Text>
                    </Menu.Item>
                    <Menu.Item
                        leftSection={<NobodyGlyph size={16} />}
                        onClick={() => onRemove(chip, true)}
                    >
                        Not them
                        <Text size="xs" c="dimmed">
                            {NOT_THEM_HINT}
                        </Text>
                    </Menu.Item>
                </Menu.Dropdown>
            </Menu>
        ) : (
            <UnstyledButton
                className={className}
                aria-label={`Remove ${name}`}
                onClick={() => onRemove(chip)}
            >
                <CloseGlyph size={glyph} />
            </UnstyledButton>
        );

    // What the peek card offers that only makes sense on this item.
    const actions = (
        <>
            {face?.seek && (
                <PeekAction label="Go to their face" hint={face.at} onClick={face.seek} />
            )}
            {moment && <PeekAction label={frameLabel} onClick={() => setFraming(moment.atMs())} />}
            {removeChoice ? (
                <>
                    <PeekAction
                        label="Remove tag"
                        detail={REMOVE_HINT}
                        onClick={() => onRemove(chip, false)}
                    />
                    <PeekAction
                        label="Not them"
                        detail={NOT_THEM_HINT}
                        onClick={() => onRemove(chip, true)}
                    />
                </>
            ) : (
                <PeekAction label="Remove tag" onClick={() => onRemove(chip)} />
            )}
        </>
    );

    const framer = moment && tagId && framing !== undefined && (
        <TagPictureDialog
            opened
            onClose={() => setFraming(undefined)}
            tag={{ id: tagId, name, kind }}
            mediaId={moment.mediaId}
            atMs={framing}
        />
    );

    const dialog = (
        <>
            {framer}
            {searching && tagId && (
                <WebSearchDialog tagId={tagId} onClose={() => setSearching(false)} />
            )}
        </>
    );

    if (slip) {
        const body = (
            <>
                {/* No glyph where there is no picture: a frame around nothing, on every one. */}
                {picture && (
                    <span className={classes.slipPicture}>
                        <TagPictureArt picture={picture} size="small" />
                    </span>
                )}
                <span className={classes.label}>{name}</span>
                <SharedMark kind={kind} isPrivate={chip.private} />
            </>
        );

        return (
            <span className={classes.slip} data-pending={pending || undefined} data-source={source}>
                {tagId ? (
                    <TagPeek tagId={tagId} actions={actions} position="bottom-start">
                        <Link
                            href={`/tags/${encodeURIComponent(tagId)}`}
                            prefetch={false}
                            className={classes.slipName}
                            title={name}
                        >
                            {body}
                        </Link>
                    </TagPeek>
                ) : (
                    <span className={classes.slipName} title={name}>
                        {body}
                    </span>
                )}
                {removeControl(classes.end, 10)}
                {dialog}
            </span>
        );
    }

    if (picture || face || card) {
        // The picture drawn at 148-176 CSS pixels: the 600-pixel rendering, since the 240 is a
        // blur at that size on any screen denser than 1x.
        const body = (
            <>
                {picture ? (
                    <TagPictureArt picture={picture} size="large" />
                ) : (
                    <span className={classes.placeholder}>
                        <TagKindGlyph kind={kind} />
                    </span>
                )}
                <span className={classes.scrim}>
                    <span className={classes.tileName}>{name}</span>
                    {face?.caption && <span className={classes.tileCaption}>{face.caption}</span>}
                </span>
            </>
        );

        return (
            <span
                className={classes.tile}
                data-portrait={kind === "performer" || undefined}
                data-source={source}
                data-pending={pending || undefined}
            >
                {/* A chip still being saved has no tag to go to: drawn, going nowhere. */}
                {tagId ? (
                    <TagPeek tagId={tagId} actions={actions} position="right-start">
                        <Link
                            href={`/tags/${encodeURIComponent(tagId)}`}
                            prefetch={false}
                            className={classes.tilePicture}
                            title={name}
                        >
                            {body}
                        </Link>
                    </TagPeek>
                ) : (
                    <span className={classes.tilePicture} title={name}>
                        {body}
                    </span>
                )}
                {face && <span className={classes.cameo}>{face.cameo}</span>}
                {removeControl(classes.tileRemove, 12)}
                {dialog}
            </span>
        );
    }

    return (
        <span className={classes.chip} data-pending={pending || undefined} data-source={source}>
            {tagId ? (
                menu(
                    <UnstyledButton className={classes.name} title={name}>
                        <span className={classes.label}>{name}</span>
                        <SharedMark kind={kind} isPrivate={chip.private} />
                    </UnstyledButton>
                )
            ) : (
                <span className={classes.name} title={name}>
                    <span className={classes.label}>{name}</span>
                </span>
            )}

            {removeControl(classes.end, 10)}
            {dialog}
        </span>
    );
};
