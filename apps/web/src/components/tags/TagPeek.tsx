"use client";

import { cloneElement, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
    Anchor,
    Drawer,
    Group,
    Popover,
    Skeleton,
    Stack,
    Text,
    UnstyledButton,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";

import type { TagPeek as TagPeekData } from "@private-stock/core";

import { FavoriteToggle } from "@/components/FavoriteToggle";
import { useTagFavorite, useTagPeek } from "@/lib/api/tags";
import { facetLabel } from "@/lib/facetLabels";
import { since } from "@/lib/since";
import { useCloseOnBack } from "@/lib/useCloseOnBack";
import { today } from "@/lib/useTagSeed";

import { RatingHistogram } from "./RatingHistogram";
import { TagKindGlyph } from "./TagKindGlyph";
import { useWebSearchAvailable, WebSearchDialog, webSearchTitle } from "./WebSearch";
import classes from "./TagPeek.module.scss";

/**
 * A tag at a glance, over its name (§6 "A tag's peek card").
 *
 * Wraps any name or picture that leads to a tag: `<TagPeek tagId={id}><Anchor …/></TagPeek>`.
 * The child keeps its own click -- a name still opens what it opened -- and gains a card:
 *
 * - **A pointer that settles** on it opens the card after `OPEN_DELAY_MS`, and the request is
 *   sent the moment the pointer arrives, so the wait and the read overlap. Passing over a list of
 *   names on the way somewhere else opens nothing and costs only the names actually rested on.
 * - **The card is somewhere to go**, not a tooltip: it stays open while the pointer is over it,
 *   and its heart, thumbnails, columns and links all work. Leaving both closes it after
 *   `CLOSE_DELAY_MS`, long enough to cross the gap between the name and the card.
 * - **A long press** opens it on a phone, where there is no hover. The tap that ends the press is
 *   swallowed, so the name does not also navigate; a plain tap navigates as it always did. On a
 *   phone the card is then a sheet from the bottom of the screen: there is no room beside a name.
 *
 * Built on a controlled `Popover` rather than Mantine's `HoverCard`, which has no way to be
 * opened by anything but a hover.
 *
 * The child must take a ref (a Mantine component, a DOM element, or a forwardRef).
 *
 * `actions` adds a section under the links, "On this item", for what a place knows that the tag
 * does not: an item's tile puts its face, its frame and its × there (`PeekAction`). Choosing one
 * closes the card.
 */

const OPEN_DELAY_MS = 350;
const CLOSE_DELAY_MS = 150;
const LONG_PRESS_MS = 500;
/** How long after the finger lifts a click still belongs to the long press. */
const PRESS_CLICK_MS = 400;

/** A phone, upright or on its side: too small for the card to sit beside anything. */
const PHONE = "(max-width: 48em), (pointer: coarse) and (max-height: 32em)";

interface TagPeekProps {
    tagId: string;
    children: React.ReactElement<React.HTMLAttributes<HTMLElement>>;
    /** "On this item": `PeekAction`s for what only the place the card opens from knows. */
    actions?: React.ReactNode;
    /**
     * Where the card opens. Under a name by default; beside a tall picture, whose card would
     * otherwise flip above it and run off the top of the screen.
     */
    position?: "bottom-start" | "right-start";
}

export const TagPeek: React.FC<TagPeekProps> = ({
    tagId,
    children,
    actions,
    position = "bottom-start",
}) => {
    // By what opened it: a hover's card is always a popover, even in a narrow desktop window.
    const [opened, setOpened] = useState<"hover" | "press" | null>(null);
    const sheet = (useMediaQuery(PHONE) ?? false) && opened === "press";
    const close = useCallback(() => setOpened(null), []);
    // Asked for once the pointer arrives, and kept: a second hover reads the cache.
    const [wanted, setWanted] = useState(false);
    const [searching, setSearching] = useState(false);
    const openTimer = useRef<number | undefined>(undefined);
    const closeTimer = useRef<number | undefined>(undefined);
    const pressTimer = useRef<number | undefined>(undefined);
    const pressed = useRef(false);
    /** When the finger of the last press lifted; infinite while it is down. */
    const releasedAt = useRef(0);

    // A phone's Back closes the sheet, rather than leaving the page under it (§14).
    useCloseOnBack(sheet, close);

    const clear = (timer: React.MutableRefObject<number | undefined>): void => {
        window.clearTimeout(timer.current);
        timer.current = undefined;
    };

    useEffect(
        () => () => {
            clear(openTimer);
            clear(closeTimer);
            clear(pressTimer);
        },
        []
    );

    const stay = useCallback(() => clear(closeTimer), []);

    const leave = useCallback(() => {
        clear(openTimer);
        clear(closeTimer);
        closeTimer.current = window.setTimeout(() => setOpened(null), CLOSE_DELAY_MS);
    }, []);

    const onPointerEnter = (event: React.PointerEvent): void => {
        if (event.pointerType !== "mouse") return;

        stay();
        setWanted(true);
        clear(openTimer);
        openTimer.current = window.setTimeout(() => setOpened("hover"), OPEN_DELAY_MS);
    };

    const onPointerLeave = (event: React.PointerEvent): void => {
        if (event.pointerType === "mouse") leave();
    };

    const onPointerDown = (event: React.PointerEvent): void => {
        if (event.pointerType === "mouse") return;

        pressed.current = false;
        releasedAt.current = Infinity;
        setWanted(true);
        clear(pressTimer);
        pressTimer.current = window.setTimeout(() => {
            pressed.current = true;
            setOpened("press");
        }, LONG_PRESS_MS);
    };

    const endPress = (): void => {
        clear(pressTimer);
        releasedAt.current = performance.now();
    };

    // The sheet rises under the finger that is still pressing, so lifting it could land a click on
    // what has just appeared there: closing it, or choosing "Remove tag".
    const onSheetClickCapture = (event: React.MouseEvent): void => {
        if (performance.now() - releasedAt.current > PRESS_CLICK_MS) return;

        event.preventDefault();
        event.stopPropagation();
    };

    // The tap that ends a long press is not a tap on the name.
    const onClickCapture = (event: React.MouseEvent): void => {
        if (!pressed.current) return;

        pressed.current = false;
        event.preventDefault();
        event.stopPropagation();
    };

    // A long press on a link is also the browser's own menu for it; the card is what was asked for.
    const onContextMenu = (event: React.MouseEvent): void => {
        if (pressTimer.current !== undefined || pressed.current) event.preventDefault();
    };

    const { data, isError } = useTagPeek(tagId, today(), wanted);

    // The child's own handlers still run, ahead of the card's.
    const childProps = children.props;
    const withChild =
        <E,>(theirs: ((event: E) => void) | undefined, own: (event: E) => void) =>
        (event: E): void => {
            theirs?.(event);
            own(event);
        };

    const card = (
        <>
            {data ? (
                <PeekBody
                    peek={data}
                    replace={sheet}
                    onSearch={() => {
                        close();
                        setSearching(true);
                    }}
                />
            ) : isError ? (
                <Text size="sm" c="dimmed">
                    Couldn&apos;t load this one.
                </Text>
            ) : (
                <PeekSkeleton />
            )}
            {/* Here rather than in the body, so they work before the figures land: they
                need nothing the request brings. A choice closes the card. */}
            {actions && (
                <div className={classes.actions} onClick={() => close()}>
                    <Text className={classes.actionsLabel}>On this item</Text>
                    {actions}
                </div>
            )}
        </>
    );

    return (
        <>
            <Popover
                opened={opened !== null && !sheet}
                onChange={(open) => {
                    if (!open) close();
                }}
                position={position}
                shadow="md"
                withinPortal
                width={320}
                offset={6}
                middlewares={{ flip: true, shift: { padding: 8 } }}
            >
                <Popover.Target>
                    {cloneElement(children, {
                        onPointerEnter: withChild(childProps.onPointerEnter, onPointerEnter),
                        onPointerLeave: withChild(childProps.onPointerLeave, onPointerLeave),
                        onPointerDown: withChild(childProps.onPointerDown, onPointerDown),
                        onPointerUp: withChild(childProps.onPointerUp, endPress),
                        onPointerCancel: withChild(childProps.onPointerCancel, endPress),
                        onClickCapture: withChild(childProps.onClickCapture, onClickCapture),
                        onContextMenu: withChild(childProps.onContextMenu, onContextMenu),
                        className: [childProps.className, classes.target].filter(Boolean).join(" "),
                    })}
                </Popover.Target>
                <Popover.Dropdown
                    className={classes.card}
                    onPointerEnter={(event: React.PointerEvent) => {
                        if (event.pointerType === "mouse") stay();
                    }}
                    onPointerLeave={onPointerLeave}
                >
                    {card}
                </Popover.Dropdown>
            </Popover>
            {/* React's events cross the portal, so this hears a click on the sheet or behind it. */}
            <span style={{ display: "contents" }} onClickCapture={onSheetClickCapture}>
                <Drawer
                    opened={sheet}
                    onClose={close}
                    position="bottom"
                    size="auto"
                    withCloseButton={false}
                    padding="md"
                    classNames={{ body: classes.sheet }}
                    styles={{ content: { height: "auto", maxHeight: "90dvh" } }}
                >
                    {card}
                </Drawer>
            </span>
            {/* Out here rather than in the card, which goes as soon as the pointer leaves it. */}
            {searching && <WebSearchDialog tagId={tagId} onClose={() => setSearching(false)} />}
        </>
    );
};

const number = (value: number): string => value.toLocaleString();

const stars = (average: number | null): string =>
    average === null ? "—" : `${average.toFixed(1)}★`;

/** A Library set of this tag's items; videos unless it has none (§14e "Videos unless you ask"). */
const library = (peek: TagPeekData): string =>
    `/?${new URLSearchParams({
        view: "grid",
        kind: peek.videoCount > 0 ? "video" : "image",
        tags: peek.tag.id,
    }).toString()}`;

/** "142 videos · 38 photos · 9 clips", leaving out what there is none of. */
const counts = (peek: TagPeekData): string =>
    [
        [peek.videoCount, "video", "videos"],
        [peek.imageCount, "photo", "photos"],
        [peek.clipCount, "clip", "clips"],
    ]
        .filter(([count]) => (count as number) > 0)
        .map(([count, one, many]) => `${number(count as number)} ${count === 1 ? one : many}`)
        .join(" · ");

const PeekBody: React.FC<{
    peek: TagPeekData;
    onSearch: () => void;
    /** In a sheet, a link takes the place of the history entry Back closes the sheet by. */
    replace: boolean;
}> = ({ peek, onSearch, replace }) => {
    const { tag, ratings, strip } = peek;
    const { favorite, toggle, burstKey } = useTagFavorite(tag.id, peek.favorite);
    const aliases = tag.aliases ?? [];
    const hasEngines = useWebSearchAvailable(tag.kind);
    const searchable = (hasEngines && !tag.unnamed) || (tag.links?.length ?? 0) > 0;
    const performer = tag.kind === "performer";
    const page = `/tags/${encodeURIComponent(tag.id)}`;
    const { mine, room } = ratings;
    const label = [facetLabel(tag.kind), counts(peek)].filter(Boolean).join(" · ");

    return (
        <Stack gap="sm">
            <Group gap="sm" wrap="nowrap" align="flex-start">
                <Link
                    href={page}
                    replace={replace}
                    prefetch={false}
                    className={classes.picture}
                    data-portrait={performer || undefined}
                    tabIndex={-1}
                    aria-hidden
                >
                    {tag.picture ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={tag.picture.smallUrl} alt="" decoding="async" />
                    ) : (
                        <TagKindGlyph kind={tag.kind} />
                    )}
                </Link>
                <Stack gap={2} className={classes.heading}>
                    <Anchor
                        component={Link}
                        href={page}
                        replace={replace}
                        prefetch={false}
                        className={classes.name}
                        title={tag.name}
                    >
                        {tag.name}
                    </Anchor>
                    {aliases.length > 0 && (
                        <Text size="xs" c="dimmed" lineClamp={1}>
                            also {aliases.slice(0, 2).join(", ")}
                            {aliases.length > 2 && ` +${aliases.length - 2}`}
                        </Text>
                    )}
                    <Text size="xs" c="dimmed">
                        {label}
                    </Text>
                </Stack>
                <FavoriteToggle
                    favorite={favorite}
                    onToggle={toggle}
                    burstKey={burstKey}
                    size="input-xs"
                    subject={tag.name}
                />
            </Group>

            {peek.videoCount > 0 && (
                <Stack gap={4}>
                    {/* The words first and the shape after, small and quiet (2026-12-10): it
                        is a glance at a tag, and the full histogram is on the tag's page. */}
                    {mine.rated > 0 ? (
                        <>
                            <Text size="xs">
                                {number(mine.rated)} rated of {number(peek.videoCount)} · avg{" "}
                                {stars(mine.average)}
                                {room.average !== null && (
                                    <Text span size="xs" c="dimmed">
                                        {" "}
                                        · your usual {stars(room.average)}
                                    </Text>
                                )}
                            </Text>
                            <RatingHistogram
                                counts={mine.counts}
                                room={room.counts}
                                height={28}
                                quiet
                            />
                        </>
                    ) : (
                        <Text size="xs" c="dimmed">
                            None of the {number(peek.videoCount)} videos rated yet
                        </Text>
                    )}
                    <Text size="xs" c="dimmed">
                        {mine.unwatched > 0
                            ? `${number(mine.unwatched)} never watched · `
                            : "All watched · "}
                        {/* Opened, not watched: a view that never counted as watching still
                            sets the last view (§14i). */}
                        {mine.lastViewedAt === null
                            ? "never opened"
                            : `last opened ${since(mine.lastViewedAt)} ago`}
                    </Text>
                </Stack>
            )}

            {strip.length > 0 && (
                <div className={classes.strip}>
                    {strip.map((item) => (
                        <Link
                            key={item.id}
                            href={`/media/${item.id}`}
                            replace={replace}
                            prefetch={false}
                            className={classes.thumb}
                            title={item.title}
                        >
                            {item.coverUrl && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={item.coverUrl} alt="" loading="lazy" decoding="async" />
                            )}
                        </Link>
                    ))}
                </div>
            )}

            <Group justify="space-between" gap="xs">
                <Anchor
                    component={Link}
                    href={library(peek)}
                    replace={replace}
                    prefetch={false}
                    size="sm"
                >
                    Show in library
                </Anchor>
                {searchable && (
                    <Anchor component="button" type="button" size="sm" onClick={onSearch}>
                        {webSearchTitle(tag)}
                    </Anchor>
                )}
                <Anchor component={Link} href={page} replace={replace} prefetch={false} size="sm">
                    {performer ? "Their page" : "Tag page"} →
                </Anchor>
            </Group>
        </Stack>
    );
};

/** One choice under "On this item": a row, with the moment or a line of what it means. */
export const PeekAction: React.FC<{
    label: string;
    onClick: () => void;
    /** Beside the label: a moment. */
    hint?: string;
    /** Under the label: what choosing it does. */
    detail?: string;
}> = ({ label, onClick, hint, detail }) => (
    <UnstyledButton className={classes.action} onClick={onClick}>
        <span className={classes.actionLine}>
            <span>{label}</span>
            {hint && <span className={classes.actionHint}>{hint}</span>}
        </span>
        {detail && <span className={classes.actionDetail}>{detail}</span>}
    </UnstyledButton>
);

/** The card's shape while it loads, so it does not jump when the figures land. */
const PeekSkeleton: React.FC = () => (
    <Stack gap="sm" aria-busy>
        <Group gap="sm" wrap="nowrap">
            <Skeleton height={80} width={64} radius="md" />
            <Stack gap={6} style={{ flex: 1 }}>
                <Skeleton height={14} width="70%" />
                <Skeleton height={10} width="50%" />
                <Skeleton height={10} width="80%" />
            </Stack>
        </Group>
        <Skeleton height={10} width="70%" />
        <Skeleton height={28} />
        <Skeleton height={10} width="60%" />
        <Skeleton height={44} />
    </Stack>
);
