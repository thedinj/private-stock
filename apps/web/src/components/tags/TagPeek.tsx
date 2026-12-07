"use client";

import { cloneElement, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Anchor, Group, Popover, Skeleton, Stack, Text } from "@mantine/core";

import type { TagPeek as TagPeekData } from "@private-stock/core";

import { FavoriteToggle } from "@/components/FavoriteToggle";
import { useTagFavorite, useTagPeek } from "@/lib/api/tags";
import { facetLabel } from "@/lib/facetLabels";
import { since } from "@/lib/since";
import { today } from "@/lib/useTagSeed";

import { RatingHistogram } from "./RatingHistogram";
import { TagKindGlyph } from "./TagKindGlyph";
import { useWebSearchAvailable, WebSearchDialog } from "./WebSearch";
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
 *   swallowed, so the name does not also navigate; a plain tap navigates as it always did.
 *
 * Built on a controlled `Popover` rather than Mantine's `HoverCard`, which has no way to be
 * opened by anything but a hover.
 *
 * The child must take a ref (a Mantine component, a DOM element, or a forwardRef).
 */

const OPEN_DELAY_MS = 350;
const CLOSE_DELAY_MS = 150;
const LONG_PRESS_MS = 500;

interface TagPeekProps {
    tagId: string;
    children: React.ReactElement<React.HTMLAttributes<HTMLElement>>;
}

export const TagPeek: React.FC<TagPeekProps> = ({ tagId, children }) => {
    const [opened, setOpened] = useState(false);
    // Asked for once the pointer arrives, and kept: a second hover reads the cache.
    const [wanted, setWanted] = useState(false);
    const [searching, setSearching] = useState(false);
    const openTimer = useRef<number | undefined>(undefined);
    const closeTimer = useRef<number | undefined>(undefined);
    const pressTimer = useRef<number | undefined>(undefined);
    const pressed = useRef(false);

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
        closeTimer.current = window.setTimeout(() => setOpened(false), CLOSE_DELAY_MS);
    }, []);

    const onPointerEnter = (event: React.PointerEvent): void => {
        if (event.pointerType !== "mouse") return;

        stay();
        setWanted(true);
        clear(openTimer);
        openTimer.current = window.setTimeout(() => setOpened(true), OPEN_DELAY_MS);
    };

    const onPointerLeave = (event: React.PointerEvent): void => {
        if (event.pointerType === "mouse") leave();
    };

    const onPointerDown = (event: React.PointerEvent): void => {
        if (event.pointerType === "mouse") return;

        pressed.current = false;
        setWanted(true);
        clear(pressTimer);
        pressTimer.current = window.setTimeout(() => {
            pressed.current = true;
            setOpened(true);
        }, LONG_PRESS_MS);
    };

    const endPress = (): void => clear(pressTimer);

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

    return (
        <>
            <Popover
                opened={opened}
                onChange={setOpened}
                position="bottom-start"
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
                    {data ? (
                        <PeekBody
                            peek={data}
                            onSearch={() => {
                                setOpened(false);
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
                </Popover.Dropdown>
            </Popover>
            {/* Out here rather than in the card, which goes as soon as the pointer leaves it. */}
            {searching && <WebSearchDialog tagId={tagId} onClose={() => setSearching(false)} />}
        </>
    );
};

const number = (value: number): string => value.toLocaleString();

const stars = (average: number | null): string =>
    average === null ? "—" : `${average.toFixed(1)}★`;

/** A Library set of this tag's items; videos unless it has none (§14e "Videos unless you ask"). */
const library = (peek: TagPeekData, extra: Record<string, string> = {}): string =>
    `/?${new URLSearchParams({
        view: "grid",
        kind: peek.videoCount > 0 ? "video" : "image",
        tags: peek.tag.id,
        ...extra,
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

const PeekBody: React.FC<{ peek: TagPeekData; onSearch: () => void }> = ({ peek, onSearch }) => {
    const { tag, ratings, strip } = peek;
    const { favorite, toggle, burstKey } = useTagFavorite(tag.id, peek.favorite);
    const aliases = tag.aliases ?? [];
    const searchable = useWebSearchAvailable(tag.kind);
    const performer = tag.kind === "performer";
    const page = `/tags/${encodeURIComponent(tag.id)}`;
    const { mine, room } = ratings;
    const label = [facetLabel(tag.kind), counts(peek)].filter(Boolean).join(" · ");

    return (
        <Stack gap="sm">
            <Group gap="sm" wrap="nowrap" align="flex-start">
                <Link
                    href={page}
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
                    {mine.rated > 0 ? (
                        <>
                            <RatingHistogram
                                counts={mine.counts}
                                room={room.counts}
                                href={(n) =>
                                    library(peek, {
                                        minRating: String(n),
                                        maxRating: String(n),
                                    })
                                }
                                height={56}
                            />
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
                <Anchor component={Link} href={library(peek)} prefetch={false} size="sm">
                    Show in library
                </Anchor>
                {searchable && (
                    <Anchor component="button" type="button" size="sm" onClick={onSearch}>
                        Search the web
                    </Anchor>
                )}
                <Anchor component={Link} href={page} prefetch={false} size="sm">
                    {performer ? "Their page" : "Tag page"} →
                </Anchor>
            </Group>
        </Stack>
    );
};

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
        <Skeleton height={56} />
        <Skeleton height={10} width="60%" />
        <Skeleton height={44} />
    </Stack>
);
