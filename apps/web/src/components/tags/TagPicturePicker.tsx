"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import {
    Anchor,
    Box,
    Button,
    Group,
    Loader,
    Modal,
    SegmentedControl,
    Skeleton,
    Stack,
    Text,
    UnstyledButton,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { useQuery } from "@tanstack/react-query";

import { tagPictureAspect, type FaceReviewFace, type MediaListItem } from "@private-stock/core";

import { BROWSE_TOUCH_HEIGHT } from "@/components/browse/BrowseToolbar";
import { LoadFailed } from "@/components/LoadFailed";
import { FaceCropView } from "@/components/faces/FaceCropView";
import { useConfirmedFaces } from "@/lib/api/faces";
import { mediaDetailQuery } from "@/lib/api/media";
import { queryKeys } from "@/lib/api/queryKeys";
import { DEFAULT_VIEW, viewToRequestParams } from "@/lib/libraryQuery";
import { fetchLibraryPage } from "@/lib/playFromTop";
import { useCloseOnBack, useStepOnBack } from "@/lib/useCloseOnBack";

import { KeepStandInDialog } from "./KeepStandInDialog";
import { TagPictureDialog } from "./TagPictureDialog";
import classes from "./TagPicturePicker.module.scss";

/**
 * Choosing a tag's picture (§6 "A tag's picture"): the one place it is chosen from, whichever
 * menu opened it.
 *
 * - **Faces**, for a library performer, to an administrator: every face confirmed as them or settled by a tag,
 *   every moment, photographs' first -- a photograph is nearly always sharper than a frame of a
 *   video -- and within each the largest first. The box starts around the face pressed.
 * - **Photos**: the tag's photographs, the largest first, a page at a time, each going straight
 *   to the framing.
 * - **Videos**: the tag's videos, the largest first, then one of a video's frames -- the
 *   generated ones along it and anybody's captures. Any other moment is chosen on the item
 *   itself, from the tag's menu, where the player is.
 * - **The stand-in** shown while the tag has no picture, kept as it is -- when it happens to be
 *   right, that is the quickest picture there is.
 *
 * Photos and videos are asked for as the library's grid asks for them, so the two share a cache.
 * Every item and frame is drawn in the shape of the tag's picture -- a portrait for a performer,
 * a landscape frame for anything else -- so what is chosen from looks as the picture will.
 *
 * The sources are offered in that order, opening on the first with something in it. Each choice
 * is a step Back undoes (`useStepOnBack`): from the framing, Back is the list it was chosen from,
 * where it was left -- the same pages shown, scrolled to the same place.
 */

type Source = "faces" | "photos" | "videos";
type ItemKind = "image" | "video";

interface TagPicturePickerProps {
    opened: boolean;
    onClose: () => void;
    tag: { id: string; name: string; kind: string };
    /** Whether the tag has photographs to offer. */
    photos: boolean;
    /** Whether the tag has videos to offer. */
    videos: boolean;
    /** Offer the faces confirmed as them or settled by a tag: a library performer, to an administrator. */
    faces: boolean;
    /** The picture shown while the tag has none, to keep as it is. */
    standIn: (MediaListItem & { coverUrl: string }) | null;
    onDone?: (message: string) => void;
}

const SOURCE_LABELS: Record<Source, string> = {
    faces: "Faces",
    photos: "Photos",
    videos: "Videos",
};

const SOURCE_HINTS: Record<Source, string> = {
    faces: "Photos' faces first: they make the sharpest pictures. Pick one to frame.",
    photos: "The largest photos first: they make the sharpest pictures. Pick one to frame.",
    videos: "The largest videos first. Pick one, then the moment to frame.",
};

const kindOf = (source: "photos" | "videos"): ItemKind => (source === "photos" ? "image" : "video");

/** A photograph's size, as a phone's camera would state it: "12 MP". */
const megapixels = (item: MediaListItem): string | null =>
    item.width && item.height
        ? `${Math.max(1, Math.round((item.width * item.height) / 1_000_000))} MP`
        : null;

/** A video's size by its short side, as the library's resolution filter reads it: "1080p". */
const lines = (item: MediaListItem): string | null =>
    item.width && item.height ? `${Math.min(item.width, item.height)}p` : null;

/** The picture's shape, for the tiles to take: a portrait grid packs narrower columns. */
const shapeOf = (aspect: number): { style: React.CSSProperties; "data-shape": string } => ({
    style: { "--choice-aspect": String(aspect) } as React.CSSProperties,
    "data-shape": aspect < 1 ? "portrait" : "landscape",
});

/** The nearest ancestor that scrolls: the modal's content, wherever Mantine puts it. */
const scrollerOf = (element: HTMLElement | null): HTMLElement | null => {
    for (let node = element?.parentElement ?? null; node; node = node.parentElement) {
        const { overflowY } = window.getComputedStyle(node);

        if (overflowY === "auto" || overflowY === "scroll") return node;
    }

    return null;
};

const FrameChoices: React.FC<{
    mediaId: string;
    aspect: number;
    onPick: (atMs: number) => void;
}> = ({ mediaId, aspect, onPick }) => {
    const { data, error, refetch } = useQuery({
        ...mediaDetailQuery(mediaId),
    });

    if (error) {
        return <LoadFailed error={error} what="its frames" onRetry={() => void refetch()} />;
    }

    if (!data) {
        return <Loader size="sm" color="brass" />;
    }

    const frames = data.frames.filter((frame) => frame.atMs !== null);

    if (frames.length === 0) {
        return (
            <Text size="sm" c="dimmed">
                This video has no frames yet. Open it and use the tag&rsquo;s menu there.
            </Text>
        );
    }

    return (
        <Box className={classes.grid} {...shapeOf(aspect)}>
            {frames.map((frame) => (
                <UnstyledButton
                    key={frame.artifactId}
                    className={classes.choice}
                    onClick={() => onPick(frame.atMs!)}
                    aria-label="Frame this moment"
                >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={frame.url} alt="" loading="lazy" decoding="async" />
                </UnstyledButton>
            ))}
        </Box>
    );
};

const FaceChoices: React.FC<{
    tagId: string;
    name: string;
    onPick: (face: FaceReviewFace) => void;
}> = ({ tagId, name, onPick }) => {
    const { data, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } =
        useConfirmedFaces(tagId, true);
    const faces = data?.pages.flatMap((page) => page.faces) ?? [];

    if (error) {
        return <LoadFailed error={error} what="their faces" onRetry={() => void refetch()} />;
    }

    if (!data) {
        return <Skeleton height={80} radius="md" />;
    }

    if (faces.length === 0) {
        return (
            <Text size="sm" c="dimmed">
                No face is known to be {name} yet. Confirm some on{" "}
                {/* Replacing the dialogue's entry, so Back from there is the tag's page. */}
                <Anchor component={Link} href={`/tags/${tagId}/organise`} replace>
                    their Organise page
                </Anchor>
                , or choose from their photos or videos.
            </Text>
        );
    }

    // Photographs' faces come first (`everyFaceOf`), so each kind is one run under a head.
    const runs = (["image", "video"] as const)
        .map((kind) => ({ kind, faces: faces.filter((face) => face.kind === kind) }))
        .filter((run) => run.faces.length > 0);

    return (
        <Stack gap="sm">
            {runs.map((run) => (
                <Stack key={run.kind} gap={6}>
                    {runs.length > 1 && (
                        <Text size="xs" fw={600} c="dimmed" tt="uppercase">
                            {run.kind === "image" ? "From photos" : "From videos"}
                        </Text>
                    )}
                    <Box className={classes.faces}>
                        {run.faces.map((face, index) => (
                            <UnstyledButton
                                key={`${face.mediaId}:${face.atMs ?? ""}:${index}`}
                                onClick={() => onPick(face)}
                                aria-label="Frame a picture around this face"
                                className={classes.face}
                            >
                                <FaceCropView crop={face.crop} size={80} />
                            </UnstyledButton>
                        ))}
                    </Box>
                </Stack>
            ))}
            {hasNextPage && (
                <Button
                    variant="default"
                    h={44}
                    loading={isFetchingNextPage}
                    onClick={() => void fetchNextPage()}
                >
                    Show more · {(data.pages[0].total - faces.length).toLocaleString()} left
                </Button>
            )}
        </Stack>
    );
};

/**
 * One page of the tag's photographs or videos, largest first. The last page shown offers the
 * next, so the pages share the grid's cache entries rather than an infinite query of their own.
 */
const ItemPage: React.FC<{
    kind: ItemKind;
    aspect: number;
    filter: URLSearchParams;
    page: number;
    last: boolean;
    onMore: () => void;
    onPick: (item: MediaListItem) => void;
}> = ({ kind, aspect, filter, page, last, onMore, onPick }) => {
    const { data, error, refetch } = useQuery({
        queryKey: queryKeys.media.page(filter.toString(), page),
        queryFn: () => fetchLibraryPage(filter, page),
    });
    const what = kind === "image" ? "photos" : "videos";

    if (error) {
        return <LoadFailed error={error} what={`their ${what}`} onRetry={() => void refetch()} />;
    }

    if (!data) {
        return last ? <Skeleton height={120} radius="md" /> : null;
    }

    if (page === 0 && data.items.length === 0) {
        return (
            <Text size="sm" c="dimmed">
                None of their {what} can be shown here.
            </Text>
        );
    }

    return (
        <>
            <Box className={classes.grid} {...shapeOf(aspect)}>
                {data.items.map((item) => {
                    const size = kind === "image" ? megapixels(item) : lines(item);

                    return (
                        <UnstyledButton
                            key={item.id}
                            className={classes.choice}
                            onClick={() => onPick(item)}
                            title={item.title}
                            aria-label={
                                kind === "image"
                                    ? `Frame a picture from ${item.title}`
                                    : `Choose a moment of ${item.title}`
                            }
                        >
                            {item.coverUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={item.coverUrl} alt="" loading="lazy" decoding="async" />
                            ) : (
                                <Box className={classes.blank} />
                            )}
                            {size && <span className={classes.size}>{size}</span>}
                        </UnstyledButton>
                    );
                })}
            </Box>
            {last && data.hasMore && (
                <Button variant="default" h={44} onClick={onMore}>
                    Show more
                </Button>
            )}
        </>
    );
};

const ItemChoices: React.FC<{
    tagId: string;
    kind: ItemKind;
    aspect: number;
    pages: number;
    onMore: () => void;
    onPick: (item: MediaListItem) => void;
}> = ({ tagId, kind, aspect, pages, onMore, onPick }) => {
    const filter = viewToRequestParams({
        ...DEFAULT_VIEW,
        kind,
        tags: [tagId],
        sort: "resolution",
        direction: "desc",
    });

    return (
        <Stack gap="sm">
            {Array.from({ length: pages }, (_, page) => (
                <ItemPage
                    key={page}
                    kind={kind}
                    aspect={aspect}
                    filter={filter}
                    page={page}
                    last={page === pages - 1}
                    onMore={onMore}
                    onPick={onPick}
                />
            ))}
        </Stack>
    );
};

const FIRST_PAGES: Record<ItemKind, number> = { image: 1, video: 1 };

export const TagPicturePicker: React.FC<TagPicturePickerProps> = ({
    opened,
    onClose,
    tag,
    photos,
    videos,
    faces,
    standIn,
    onDone,
}) => {
    const narrow = useMediaQuery("(max-width: 48em)", undefined, {
        getInitialValueInEffect: false,
    });
    const aspect = tagPictureAspect(tag.kind);
    // The same query the Faces tab shows, so it costs nothing more: whether there are any decides
    // whether the dialogue opens on them.
    const confirmed = useConfirmedFaces(tag.id, opened && faces);
    const noFaces = confirmed.data?.pages[0].total === 0;
    const sources = (["faces", "photos", "videos"] as const).filter((source) =>
        source === "faces" ? faces : source === "photos" ? photos : videos
    );
    const firstFull = sources.find((value) => value !== "faces" || !noFaces);
    const [chosenSource, setSource] = useState<Source | null>(null);
    const source =
        chosenSource && sources.includes(chosenSource) ? chosenSource : (firstFull ?? sources[0]);
    // How far down each list was shown, so Back from the framing finds it as it was left.
    const [pages, setPages] = useState(FIRST_PAGES);
    const scrolled = useRef<Partial<Record<Source | "frames", number>>>({});
    const listRef = useRef<HTMLDivElement>(null);
    const [item, setItem] = useState<MediaListItem | null>(null);
    const [moment, setMoment] = useState<number | null | undefined>(undefined);
    const [face, setFace] = useState<FaceReviewFace | null>(null);
    const [keeping, setKeeping] = useState(false);

    const reset = () => {
        setItem(null);
        setMoment(undefined);
        setFace(null);
        setKeeping(false);
    };

    // Closed, it opens next time at the top of the source last used.
    const close = () => {
        reset();
        setPages(FIRST_PAGES);
        scrolled.current = {};
        onClose();
    };

    useCloseOnBack(opened, close);
    // Two steps at most: something picked from the list, then -- for a video -- one of its frames.
    useStepOnBack(opened && (item !== null || face !== null || keeping), reset);
    useStepOnBack(opened && item?.kind === "video" && moment !== undefined, () =>
        setMoment(undefined)
    );

    /** Which list is on screen, and so which scroll to keep and to give back. */
    const listing: Source | "frames" | null =
        !opened || keeping || face || (item && moment !== undefined)
            ? null
            : item
              ? "frames"
              : (source ?? null);

    const remember = () => {
        const scroller = scrollerOf(listRef.current);

        if (scroller && listing) scrolled.current[listing] = scroller.scrollTop;
    };

    // Back to a list: where it was left. Its pages come from the cache, so they are drawn by now.
    useLayoutEffect(() => {
        if (!listing) return;

        const scroller = scrollerOf(listRef.current);

        if (scroller) scroller.scrollTop = scrolled.current[listing] ?? 0;
    }, [listing]);

    const pickItem = (chosen: MediaListItem) => {
        remember();
        setItem(chosen);

        // A photograph is its own moment.
        if (chosen.kind !== "video") {
            setMoment(null);
        }
    };

    const pickFace = (chosen: FaceReviewFace) => {
        remember();
        setFace(chosen);
    };

    const pickMoment = (atMs: number) => {
        remember();
        setMoment(atMs);
    };

    /** Back from the framing to the list it was chosen from: one step, as Back would. */
    const backFromFraming = () => {
        if (item?.kind === "video") {
            setMoment(undefined);
        } else {
            reset();
        }
    };

    if (!opened) {
        return null;
    }

    if (keeping && standIn) {
        return (
            <KeepStandInDialog
                item={standIn}
                tag={tag}
                onClose={close}
                onBack={reset}
                onDone={onDone}
            />
        );
    }

    if (face) {
        return (
            <TagPictureDialog
                opened
                onClose={close}
                onBack={reset}
                tag={tag}
                mediaId={face.mediaId}
                atMs={face.atMs}
                face={face.box}
                faceTile={face.kind === "video" ? face.crop : null}
                onDone={onDone}
            />
        );
    }

    if (item && moment !== undefined) {
        return (
            <TagPictureDialog
                opened
                onClose={close}
                onBack={backFromFraming}
                tag={tag}
                mediaId={item.id}
                atMs={moment}
                onDone={onDone}
            />
        );
    }

    return (
        <Modal
            opened
            onClose={close}
            title={`Picture for ${tag.name}`}
            size="xl"
            centered={!narrow}
            fullScreen={narrow}
        >
            <Stack gap="md" ref={listRef}>
                {item ? (
                    <>
                        <Group gap="xs" wrap="nowrap">
                            <Button
                                variant="subtle"
                                color="gray"
                                h={44}
                                px="xs"
                                onClick={() => setItem(null)}
                            >
                                ← Back
                            </Button>
                            <Text size="sm" truncate>
                                A moment of {item.title}
                            </Text>
                        </Group>
                        <FrameChoices mediaId={item.id} aspect={aspect} onPick={pickMoment} />
                    </>
                ) : (
                    <>
                        {standIn && (
                            <Group gap="sm" wrap="nowrap">
                                <Text size="sm" c="dimmed" style={{ flex: 1 }}>
                                    The picture shown now is a stand-in, from one of {tag.name}
                                    &rsquo;s items.
                                </Text>
                                <Button
                                    variant="light"
                                    color="brass"
                                    h={44}
                                    onClick={() => {
                                        remember();
                                        setKeeping(true);
                                    }}
                                >
                                    Keep it…
                                </Button>
                            </Group>
                        )}

                        {sources.length > 1 && (
                            <SegmentedControl
                                fullWidth
                                value={source}
                                onChange={(value) => setSource(value as Source)}
                                styles={
                                    narrow
                                        ? { label: { lineHeight: BROWSE_TOUCH_HEIGHT } }
                                        : undefined
                                }
                                data={sources.map((value) => ({
                                    value,
                                    label: SOURCE_LABELS[value],
                                }))}
                            />
                        )}

                        {source === undefined ? (
                            <Text size="sm" c="dimmed">
                                Nothing carrying {tag.name} can be shown here.
                            </Text>
                        ) : (
                            <>
                                <Text size="sm" c="dimmed">
                                    {SOURCE_HINTS[source]}
                                </Text>
                                {source === "faces" ? (
                                    <FaceChoices tagId={tag.id} name={tag.name} onPick={pickFace} />
                                ) : (
                                    <ItemChoices
                                        key={source}
                                        tagId={tag.id}
                                        kind={kindOf(source)}
                                        aspect={aspect}
                                        pages={pages[kindOf(source)]}
                                        onMore={() => {
                                            const kind = kindOf(source);

                                            setPages({ ...pages, [kind]: pages[kind] + 1 });
                                        }}
                                        onPick={pickItem}
                                    />
                                )}
                            </>
                        )}
                    </>
                )}
            </Stack>
        </Modal>
    );
};
