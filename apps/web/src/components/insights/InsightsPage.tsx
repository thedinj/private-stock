"use client";

import { forwardRef, useState } from "react";
import Link from "next/link";
import {
    ActionIcon,
    Anchor,
    Avatar,
    Badge,
    Box,
    Button,
    Group,
    Menu,
    Modal,
    Paper,
    Progress,
    SimpleGrid,
    Stack,
    Text,
    Title,
} from "@mantine/core";

import {
    INSIGHT_BARELY_MIN_ITEMS,
    INSIGHT_BELOVED_MIN,
    INSIGHT_BELOVED_POINTS,
    INSIGHT_COLD_DAYS,
    INSIGHT_FEW_ITEMS,
    INSIGHT_HOT_DAYS,
    INSIGHT_HOT_MIN,
    INSIGHT_HIT_MISS_MIN_RATED,
    INSIGHT_HIT_MISS_SHARE,
    INSIGHT_HOT_POINTS,
    INSIGHT_KEYWORD_MIN_RATED,
    INSIGHT_LOW_SCORE,
    INSIGHT_MAYBE_FAVORITE_MIN,
    INSIGHT_MIN_RATED,
    INSIGHT_NEVER_OPENED_DAYS,
    INSIGHT_PAIR_HIGH_MIN,
    INSIGHT_PAIR_MIN_ITEMS,
    INSIGHT_RISING_OUTSIDE,
    INSIGHT_WATCHED_OFTEN,
    type InsightDismissedRow,
    type InsightItemListKind,
    type InsightItemStrip,
    type InsightKeywordEntry,
    type InsightListKind,
    type InsightPairRow,
    type InsightTagRow,
    type InsightsView,
} from "@private-stock/core";

import { FavoriteToggle } from "@/components/FavoriteToggle";
import { ShelfTiles } from "@/components/library/LibraryRoom";
import { MoreGlyph } from "@/components/media/Glyph";
import { TagPeek } from "@/components/tags/TagPeek";
import { LoadFailed } from "@/components/LoadFailed";
import { EmptyState } from "@/components/shell/EmptyState";
import { PageLoader } from "@/components/shell/PageLoader";
import { PagePlate } from "@/components/shell/PagePlate";
import { roomKey } from "@/lib/activeDomain";
import {
    useBringBackInsight,
    useDismissInsight,
    useInsights,
    useRefreshInsights,
} from "@/lib/api/insights";
import { useTagFavorite } from "@/lib/api/tags";
import { formatBytes } from "@/lib/dupeTriage";
import { facetLabel, facetLabelPlural } from "@/lib/facetLabels";
import { untaggedMentionsHref } from "@/lib/libraryQuery";
import { since } from "@/lib/since";

import classes from "./InsightsPage.module.scss";

/**
 * Insights (§14i): the wall chosen in the design round (2026-11-30).
 *
 * The room's figures across the top, then one card per insight with its first few entries and
 * "See all" to unfold the rest. Performers are round avatars beside a name; every entry has a ⋯
 * menu, which is where putting it away lives. Item insights are a count over a strip of tiles.
 * Every figure opens what it counts, except the three item lists the Library cannot ask for yet
 * (§14i "Not yet") -- their tiles open the items themselves.
 *
 * Nothing here is computed on the page: it draws the snapshot the worker wrote while the site
 * was quiet, and says how old it is.
 */

const SHOWN = 5;

const number = (value: number): string => value.toLocaleString();

/** A runtime: minutes under an hour, a decimal under ten hours, whole hours above. */
const hours = (ms: number): string => {
    const h = ms / 3_600_000;

    if (h < 1) return `${Math.round(ms / 60_000)} min`;

    return h < 10 ? `${h.toFixed(1)} h` : `${number(Math.round(h))} h`;
};

const unit = (count: number, one: string): string =>
    `${number(count)} ${count === 1 ? one : `${one}s`}`;

/** Two units, the second left off when it is nothing: "11 days, 4 h", "3 weeks". */
const pair = (big: string, small: string | null): string => (small ? `${big}, ${small}` : big);

/**
 * The runtime watched back to back, in the largest unit that still reads as a number
 * (§14i): hours, then days and hours, weeks and days, months and weeks, years and months.
 */
const backToBack = (ms: number): string => {
    const totalHours = Math.round(ms / 3_600_000);

    if (totalHours < 24) return hours(ms);

    const days = Math.floor(totalHours / 24);

    if (days < 14) return pair(unit(days, "day"), totalHours % 24 ? `${totalHours % 24} h` : null);
    if (days < 61)
        return pair(unit(Math.floor(days / 7), "week"), days % 7 ? unit(days % 7, "day") : null);

    const months = Math.floor(days / 30.44);

    if (months < 12) {
        const weeks = Math.floor((days - months * 30.44) / 7);

        return pair(unit(months, "month"), weeks ? unit(weeks, "week") : null);
    }

    return pair(
        unit(Math.floor(months / 12), "year"),
        months % 12 ? unit(months % 12, "month") : null
    );
};

/** The plain average of the person's ratings, from the histogram (1★ first). */
const averageRating = (ratings: number[]): number | null => {
    const rated = ratings.reduce((sum, n) => sum + n, 0);

    return rated === 0 ? null : ratings.reduce((sum, n, i) => sum + n * (i + 1), 0) / rated;
};

const percent = (part: number, whole: number): string =>
    whole === 0 ? "—" : `${Math.round((part / whole) * 100)}%`;

const stars = (average: number | null): string =>
    average === null ? "—" : `${average.toFixed(1)}★`;

/** "3 h ago", "2 days ago": how old a time is, roughly, which is all a page like this needs. */
const ago = (iso: string, now = Date.now()): string => {
    const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));

    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes} min ago`;
    if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`;

    return `${Math.round(minutes / 1440)} days ago`;
};

/**
 * A Library set of videos: what every list and backlog line counts (§14i). The Videos tab, not
 * All: All is the mixed wall with clips and stills, and has no "Tag all as" or "Tag everything
 * matching" -- the tools these sets are opened for.
 */
const videos = (query: Record<string, string>): string =>
    `/?${new URLSearchParams({ view: "grid", kind: "video", ...query }).toString()}`;

/**
 * What put a performer on "beloved" or "hot", as the two things that counted most: "18 at 4–5★ ·
 * 9 clips". Two, because a row on a phone has room for that beside a name and no more; the card's
 * rule says what everything is worth.
 */
const breakdown = (parts: [count: number, points: number, label: string][]): string =>
    parts
        .filter(([count]) => count > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([, , label]) => label)
        .join(" · ");

/** What each taste list asks, says about its threshold, shows beside a name and opens. */
const LISTS: Record<
    InsightListKind,
    {
        title: string;
        rule: string;
        figure: (row: InsightTagRow) => string;
        open: (row: InsightTagRow) => { href: string; label: string };
    }
> = {
    ratedNotFavorite: {
        title: "Maybe a favourite?",
        rule: `Not a favourite, with ${INSIGHT_MAYBE_FAVORITE_MIN} or more videos you rated 4–5★, a quarter or more of those you rated`,
        figure: (row) => `${row.rated4 + row.rated5} at 4–5★ of ${row.rated}`,
        open: (row) => ({
            href: videos({ tags: row.tagId, minRating: "4" }),
            label: "Their 4–5★ videos",
        }),
    },
    hitAndMiss: {
        title: "Hit and miss",
        rule: `At least ${INSIGHT_HIT_MISS_MIN_RATED} rated, ${Math.round(INSIGHT_HIT_MISS_SHARE * 100)}% or more of them at 4–5★ and at 1–2★. Favourites are left out: you keep all of theirs`,
        figure: (row) => `${row.rated4 + row.rated5} hits · ${row.ratedLow} misses of ${row.rated}`,
        open: (row) => ({
            href: videos({ tags: row.tagId, minRating: "4" }),
            label: "Their 4–5★ videos",
        }),
    },
    favoritesFew: {
        title: "Favourites in short supply",
        rule: `${INSIGHT_FEW_ITEMS} videos or fewer; + is how many untagged files name them`,
        figure: (row) => `${row.videos}${row.mentions > 0 ? ` · +${row.mentions}` : ""}`,
        open: (row) =>
            row.mentions > 0
                ? {
                      href: untaggedMentionsHref(row.tagId),
                      label: "Find untagged",
                  }
                : { href: videos({ tags: row.tagId }), label: "Open their videos" },
    },
    favoritesCold: {
        title: "Favourites gone cold",
        rule: `None of their videos watched in ${INSIGHT_COLD_DAYS} days`,
        figure: (row) => since(row.lastViewedAt),
        open: (row) => ({ href: videos({ tags: row.tagId }), label: "Open their videos" }),
    },
    favoritesUnwatched: {
        title: "Favourites with unwatched items",
        rule: "Videos of theirs you have never watched",
        figure: (row) => number(row.unwatched),
        open: (row) => ({
            href: videos({ tags: row.tagId, watched: "no" }),
            label: "Open unwatched",
        }),
    },
    lowRated: {
        title: "Consistently low-rated",
        rule: `Your ratings of their videos average ${INSIGHT_LOW_SCORE}★ or less over at least ${INSIGHT_MIN_RATED}`,
        figure: (row) => `${stars(row.average)} · ${row.rated}`,
        open: (row) => ({
            href: videos({ tags: row.tagId, maxRating: String(INSIGHT_LOW_SCORE) }),
            label: "Open the low-rated",
        }),
    },
    barelyRated: {
        title: "Barely rated",
        rule: `${INSIGHT_BARELY_MIN_ITEMS}+ videos, under a quarter of them rated`,
        figure: (row) => `${row.rated} of ${number(row.videos)}`,
        open: (row) => ({
            href: videos({ tags: row.tagId, unrated: "1" }),
            label: "Open the unrated",
        }),
    },
    beloved: {
        title: "Most beloved",
        rule:
            `All time: ${INSIGHT_BELOVED_POINTS.rated5} points a 5★ video, ` +
            `${INSIGHT_BELOVED_POINTS.rated4} a 4★, ${INSIGHT_BELOVED_POINTS.hearted} a heart, ` +
            `${INSIGHT_BELOVED_POINTS.clips} a clip, ${INSIGHT_BELOVED_POINTS.captures} a capture, ` +
            `${INSIGHT_BELOVED_POINTS.listed} a playlist or reel entry; ${INSIGHT_BELOVED_MIN} to appear`,
        figure: (row) => {
            const p = INSIGHT_BELOVED_POINTS;

            return breakdown([
                [
                    row.rated5 + row.rated4,
                    row.rated5 * p.rated5 + row.rated4 * p.rated4,
                    `${number(row.rated5 + row.rated4)} at 4–5★`,
                ],
                [row.hearted, row.hearted * p.hearted, `${number(row.hearted)} ♥`],
                [row.clips, row.clips * p.clips, unit(row.clips, "clip")],
                [row.captures, row.captures * p.captures, unit(row.captures, "capture")],
                [row.listed, row.listed * p.listed, `${number(row.listed)} listed`],
            ]);
        },
        open: (row) => ({ href: videos({ tags: row.tagId }), label: "Open their videos" }),
    },
    hot: {
        title: "Hot right now",
        rule:
            `Last ${INSIGHT_HOT_DAYS} days: ${INSIGHT_HOT_POINTS.recentWatched} point a video ` +
            `watched, ${INSIGHT_HOT_POINTS.recentClips} a clip, ` +
            `${INSIGHT_HOT_POINTS.recentCaptures} a capture, ` +
            `${INSIGHT_HOT_POINTS.recentListed} a playlist or reel addition, ` +
            `${INSIGHT_HOT_POINTS.recentRatedHigh} a 4-5★ rating, ` +
            `${INSIGHT_HOT_POINTS.recentHearted} a heart; ` +
            `${INSIGHT_HOT_MIN} to appear. New: not in your top ${INSIGHT_RISING_OUTSIDE} most beloved`,
        figure: (row) => {
            const p = INSIGHT_HOT_POINTS;

            return breakdown([
                [
                    row.recentWatched,
                    row.recentWatched * p.recentWatched,
                    `${number(row.recentWatched)} watched`,
                ],
                [row.recentClips, row.recentClips * p.recentClips, unit(row.recentClips, "clip")],
                [
                    row.recentCaptures,
                    row.recentCaptures * p.recentCaptures,
                    unit(row.recentCaptures, "capture"),
                ],
                [
                    row.recentListed,
                    row.recentListed * p.recentListed,
                    `${number(row.recentListed)} added`,
                ],
                [
                    row.recentRatedHigh,
                    row.recentRatedHigh * p.recentRatedHigh,
                    `${number(row.recentRatedHigh)} rated 4-5★`,
                ],
                [
                    row.recentHearted,
                    row.recentHearted * p.recentHearted,
                    `${number(row.recentHearted)} hearted`,
                ],
            ]);
        },
        open: (row) => ({ href: videos({ tags: row.tagId }), label: "Open their videos" }),
    },
};

/** The order the cards come in: who you love and who you are into, then what to act on. */
const LIST_ORDER: InsightListKind[] = [
    "beloved",
    "hot",
    "ratedNotFavorite",
    "hitAndMiss",
    "favoritesFew",
    "favoritesCold",
    "favoritesUnwatched",
    "barelyRated",
    "lowRated",
];

const ITEM_LISTS: Record<
    InsightItemListKind,
    { title: string; rule: string; open?: () => string }
> = {
    watchedOftenUnrated: {
        title: "Watched often, never rated",
        rule: `${INSIGHT_WATCHED_OFTEN} views or more and no rating; most watched first`,
    },
    largestUnwatched: {
        title: "Largest never watched",
        rule: "Never watched, largest first",
    },
    lovedUnseen: {
        title: "Loved, not seen in a while",
        rule: `Rated 4★ or more and not opened in ${INSIGHT_COLD_DAYS} days`,
    },
    neverOpened: {
        title: "Never opened",
        rule: `Saved over ${INSIGHT_NEVER_OPENED_DAYS} days ago, by the file's date, and never watched; oldest first`,
    },
};

const ITEM_ORDER: InsightItemListKind[] = [
    "watchedOftenUnrated",
    "largestUnwatched",
    "lovedUnseen",
    "neverOpened",
];

// --- Pieces -----------------------------------------------------------------------------------

const Card: React.FC<{
    eyebrow?: string;
    title: string;
    rule?: string;
    children: React.ReactNode;
}> = ({ eyebrow, title, rule, children }) => (
    <Paper className={classes.card}>
        <Stack gap={4} mb="sm">
            {eyebrow && <span className={classes.eyebrow}>{eyebrow}</span>}
            <Title order={4} className={classes.cardTitle}>
                {title}
            </Title>
            {rule && (
                <Text size="xs" c="dimmed">
                    {rule}
                </Text>
            )}
        </Stack>
        {children}
    </Paper>
);

const Heart: React.FC<{ tagId: string; name: string; stored: boolean }> = ({
    tagId,
    name,
    stored,
}) => {
    const { favorite, toggle, burstKey } = useTagFavorite(tagId, stored);

    return (
        <FavoriteToggle
            favorite={favorite}
            onToggle={toggle}
            burstKey={burstKey}
            size={36}
            subject={name}
        />
    );
};

/**
 * A performer's round picture, with a small heart on its lower edge when the person favourites
 * them -- the performer as a whole, not anything about the list they are on. Read as the page
 * was last fetched; a heart pressed on the page reaches it with the refetch that follows.
 * `side` puts the heart on the left, for the first of a pair, whose right edge the second covers.
 *
 * Takes a ref and passes on what it is given, so a `TagPeek` can open over it.
 */
const Face = forwardRef<
    HTMLSpanElement,
    React.HTMLAttributes<HTMLSpanElement> & {
        src: string | null;
        favorite: boolean;
        side?: "left" | "right";
    }
>(({ src, favorite, side = "right", className, ...rest }, ref) => (
    <span ref={ref} className={`${classes.face} ${className ?? ""}`} {...rest}>
        <Avatar src={src} alt="" radius="xl" size={32} className={classes.faceAvatar} />
        {favorite && (
            <span
                className={classes.faceHeart}
                data-side={side}
                aria-label="A favourite"
                role="img"
            >
                ♥
            </span>
        )}
    </span>
));
Face.displayName = "Face";

/**
 * The cards whose rows the heart would say nothing on: every entry on the three Favourites
 * cards is a favourite by definition, and "Rated highly, not a favourite" carries the heart
 * button itself, which already says it.
 */
const HEART_SAYS_NOTHING: ReadonlySet<InsightListKind> = new Set([
    "ratedNotFavorite",
    "favoritesFew",
    "favoritesCold",
    "favoritesUnwatched",
]);

const TagRow: React.FC<{ row: InsightTagRow; list: InsightListKind }> = ({ row, list }) => {
    const dismiss = useDismissInsight();
    const spec = LISTS[list];
    const open = spec.open(row);

    return (
        <Group gap="sm" wrap="nowrap" className={classes.row}>
            <TagPeek tagId={row.tagId}>
                <Face
                    src={row.pictureUrl}
                    favorite={row.favorite && !HEART_SAYS_NOTHING.has(list)}
                />
            </TagPeek>
            <TagPeek tagId={row.tagId}>
                <Anchor
                    component={Link}
                    prefetch={false}
                    href={`/tags/${row.tagId}`}
                    className={classes.name}
                >
                    {row.name}
                </Anchor>
            </TagPeek>
            {row.rising && (
                <Badge size="xs" variant="light" color="brass">
                    New
                </Badge>
            )}
            <Text size="sm" c="dimmed" className={classes.figure}>
                {spec.figure(row)}
            </Text>
            {list === "ratedNotFavorite" && (
                <Heart tagId={row.tagId} name={row.name} stored={row.favorite} />
            )}
            <Menu position="bottom-end" withinPortal>
                <Menu.Target>
                    <ActionIcon
                        variant="subtle"
                        color="gray"
                        size={36}
                        aria-label={`More about ${row.name}`}
                    >
                        <MoreGlyph />
                    </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                    <Menu.Item component={Link} href={open.href} prefetch={false}>
                        {open.label}
                    </Menu.Item>
                    <Menu.Item component={Link} href={`/tags/${row.tagId}`} prefetch={false}>
                        Their page
                    </Menu.Item>
                    <Menu.Divider />
                    <Menu.Item onClick={() => dismiss.mutate({ list, row })}>
                        Not interested
                    </Menu.Item>
                </Menu.Dropdown>
            </Menu>
        </Group>
    );
};

const UNFOLDED_KEY = "ps:insightsUnfolded";

/**
 * The cards left unfolded, kept for the tab (§14i).
 *
 * Each card works by leaving the page -- a Find untagged, a performer's videos -- and the page
 * unmounted with every card folded again: coming back found the card shut and, with the page
 * that much shorter, Back's scroll restore had nowhere to put you. Kept in `sessionStorage` per
 * room, like the library's selection, so a card stays as it was left until "Show fewer", and the
 * page comes back the height it was.
 */
const readUnfolded = (): string[] => {
    try {
        const parsed: unknown = JSON.parse(sessionStorage.getItem(roomKey(UNFOLDED_KEY)) ?? "[]");

        return Array.isArray(parsed) ? parsed.filter((id) => typeof id === "string") : [];
    } catch {
        return [];
    }
};

const writeUnfolded = (id: string, open: boolean): void => {
    const others = readUnfolded().filter((other) => other !== id);

    try {
        sessionStorage.setItem(
            roomKey(UNFOLDED_KEY),
            JSON.stringify(open ? [...others, id] : others)
        );
    } catch {
        // Storage full or refused: the card still unfolds, it just will not be remembered.
    }
};

/** The first few rows, and "See all" to unfold the rest in place, remembered per card. */
const Unfolding = <T,>({
    id,
    rows,
    render,
}: {
    id: string;
    rows: T[];
    render: (row: T) => React.ReactNode;
}): React.ReactElement => {
    // Read as the card first renders, which is after the insights have loaded on the client,
    // so the page is drawn at its full height in one go for the scroll restore to land on.
    const [all, setAll] = useState(
        () => typeof window !== "undefined" && readUnfolded().includes(id)
    );
    const shown = all ? rows : rows.slice(0, SHOWN);

    return (
        <Stack gap={2}>
            {shown.map(render)}
            {rows.length > SHOWN && (
                <Button
                    variant="subtle"
                    size="compact-sm"
                    color="brass"
                    className={classes.more}
                    onClick={() => {
                        writeUnfolded(id, !all);
                        setAll(!all);
                    }}
                >
                    {all ? "Show fewer" : `See all ${rows.length}`}
                </Button>
            )}
        </Stack>
    );
};

const TagCards: React.FC<{ view: InsightsView }> = ({ view }) => (
    <>
        {LIST_ORDER.filter((list) => view.tags.performer[list].length > 0).map((list) => (
            <Card
                key={list}
                eyebrow={facetLabelPlural("performer")}
                title={LISTS[list].title}
                rule={LISTS[list].rule}
            >
                <Unfolding
                    id={list}
                    rows={view.tags.performer[list]}
                    render={(row) => <TagRow key={row.tagId} row={row} list={list} />}
                />
                <CardPutAway list={list} rows={view.dismissed} />
            </Card>
        ))}
    </>
);

/**
 * A pair's row. `figure` is what the card is about: the average on "rate highly", how often
 * they are together on "together most".
 */
const PairRow: React.FC<{ pair: InsightPairRow; figure: (pair: InsightPairRow) => string }> = ({
    pair,
    figure,
}) => (
    <Group gap="sm" wrap="nowrap" className={classes.row}>
        {/* Overlapped, as one pair; each heart on the pair's outer edge, where nothing covers it. */}
        <span className={classes.pairFaces}>
            <TagPeek tagId={pair.a.tagId}>
                <Face src={pair.a.pictureUrl} favorite={pair.a.favorite} side="left" />
            </TagPeek>
            <TagPeek tagId={pair.b.tagId}>
                <Face src={pair.b.pictureUrl} favorite={pair.b.favorite} />
            </TagPeek>
        </span>
        <Anchor
            component={Link}
            prefetch={false}
            href={videos({ tags: `${pair.a.tagId},${pair.b.tagId}` })}
            className={classes.name}
        >
            {/* Each name its own card; the link between them is still the pair's set. */}
            <TagPeek tagId={pair.a.tagId}>
                <span>{pair.a.name}</span>
            </TagPeek>{" "}
            &{" "}
            <TagPeek tagId={pair.b.tagId}>
                <span>{pair.b.name}</span>
            </TagPeek>
        </Anchor>
        <Text size="sm" c="dimmed" className={classes.figure}>
            {figure(pair)}
        </Text>
    </Group>
);

const ratedPairFigure = (pair: InsightPairRow): string =>
    `${number(pair.videos)} together · ${number(pair.high)} at 4–5★`;

const frequentPairFigure = (pair: InsightPairRow): string =>
    `${number(pair.videos)} together · ${number(pair.rated)} rated`;

/** A keyword's row: its name opens its videos at the end of the scale the card is about. */
const KeywordRow: React.FC<{ row: InsightKeywordEntry; above: boolean }> = ({ row, above }) => (
    <Group gap="sm" wrap="nowrap" className={classes.row}>
        <TagPeek tagId={row.tagId}>
            <Anchor
                component={Link}
                prefetch={false}
                href={videos(
                    above
                        ? { tags: row.tagId, minRating: "4" }
                        : { tags: row.tagId, maxRating: "2" }
                )}
                className={classes.name}
            >
                {row.name}
            </Anchor>
        </TagPeek>
        <Text size="sm" c="dimmed" className={classes.figure}>
            {stars(row.average)} · {number(row.rated)} rated
        </Text>
    </Group>
);

const KeywordCards: React.FC<{ view: InsightsView }> = ({ view }) => {
    const mean = averageRating(view.inventory.ratings);
    const rule = (side: string): string =>
        `At least ${INSIGHT_KEYWORD_MIN_RATED} rated, ${side} your average of ${stars(mean)}. Opens their ${side === "above" ? "4–5★" : "1–2★"} videos`;

    return (
        <>
            {(["above", "below"] as const)
                .filter((side) => view.keywords[side].length > 0)
                .map((side) => (
                    <Card
                        key={side}
                        eyebrow={facetLabelPlural("tag")}
                        title={
                            side === "above"
                                ? "Rated above your average"
                                : "Rated below your average"
                        }
                        rule={rule(side)}
                    >
                        <Unfolding
                            id={`keywords-${side}`}
                            rows={view.keywords[side]}
                            render={(row) => (
                                <KeywordRow key={row.tagId} row={row} above={side === "above"} />
                            )}
                        />
                    </Card>
                ))}
        </>
    );
};

const ItemCard: React.FC<{ list: InsightItemListKind; strip: InsightItemStrip }> = ({
    list,
    strip,
}) => {
    const spec = ITEM_LISTS[list];
    const href = spec.open?.();

    return (
        <Card title={spec.title} rule={spec.rule}>
            <Group justify="space-between" align="baseline" mb="xs">
                <Text className={classes.count}>
                    {number(strip.count)} {strip.count === 1 ? "video" : "videos"}
                    {strip.bytes > 0 && (
                        <span className={classes.unit}> · {formatBytes(strip.bytes)}</span>
                    )}
                </Text>
                {href && (
                    <Anchor component={Link} prefetch={false} href={href} size="sm" c="brass">
                        See all →
                    </Anchor>
                )}
            </Group>
            <ShelfTiles items={strip.items} />
        </Card>
    );
};

const BacklogCard: React.FC<{ view: InsightsView }> = ({ view }) => {
    const lines: { label: string; value: string; href?: string }[] = [
        {
            label: `No ${facetLabelPlural("performer").toLowerCase()}`,
            value: number(view.backlog.noPerformer),
            href: videos({
                groups: JSON.stringify([
                    { match: "all", rules: [{ t: "untagged", kind: "performer" }] },
                ]),
            }),
        },
    ];

    if (view.backlog.cull) {
        lines.push({
            label: "Rated 1–2★",
            value: `${number(view.backlog.cull.items)} · ${formatBytes(view.backlog.cull.bytes)}`,
            href: videos({ maxRating: "2" }),
        });
    }

    if (view.review) {
        lines.push(
            {
                label: "Duplicate groups to review",
                value: number(view.review.dupeGroups),
                href: "/review/duplicates",
            },
            {
                label: "In the bin",
                value: `${number(view.review.trashItems)} · ${formatBytes(view.review.trashBytes)}`,
                href: "/review/trash",
            }
        );
    }

    return (
        <Card title="Backlog" rule="Each line opens what it counts">
            <Stack gap={2}>
                {lines.map((line) => (
                    <Group
                        key={line.label}
                        justify="space-between"
                        wrap="nowrap"
                        className={classes.row}
                    >
                        {line.href ? (
                            <Anchor component={Link} prefetch={false} href={line.href} size="sm">
                                {line.label}
                            </Anchor>
                        ) : (
                            <Text size="sm">{line.label}</Text>
                        )}
                        <Text size="sm" c="dimmed" className={classes.figure}>
                            {line.value}
                        </Text>
                    </Group>
                ))}
            </Stack>
        </Card>
    );
};

/** A breakdown as labelled bars, largest first, each scaled to the largest. */
const Bars: React.FC<{ rows: { label: string; count: number }[] }> = ({ rows }) => {
    const top = Math.max(1, ...rows.map((row) => row.count));

    return (
        <Stack gap={6}>
            {rows.map((row) => (
                <div key={row.label}>
                    <Group justify="space-between" gap="xs">
                        <Text size="xs">{row.label}</Text>
                        <Text size="xs" c="dimmed" className={classes.figure}>
                            {number(row.count)}
                        </Text>
                    </Group>
                    <Progress value={(row.count / top) * 100} color="brass" size="sm" />
                </div>
            ))}
        </Stack>
    );
};

const RESOLUTION_LABELS: Record<string, string> = {
    "2160": "4K",
    "1440": "1440p",
    "1080": "1080p",
    "720": "720p",
    sd: "SD",
    unknown: "Unknown",
};

/** Counts per month or year as a row of columns, the latest `last` of them, oldest left. */
const Columns: React.FC<{
    months: { key: string; count: number }[];
    last: number;
    label: string;
}> = ({ months, last, label }) => {
    const recent = months.slice(-last);
    const top = Math.max(1, ...recent.map((month) => month.count));

    return (
        <Stack gap={4}>
            <div className={classes.months} role="img" aria-label={label}>
                {recent.map((month) => (
                    <div
                        key={month.key}
                        className={classes.month}
                        style={{ height: `${Math.max(4, (month.count / top) * 100)}%` }}
                        title={`${month.key}: ${number(month.count)}`}
                    />
                ))}
            </div>
            {recent.length > 0 && (
                <Group justify="space-between">
                    <Text size="xs" c="dimmed">
                        {recent[0]?.key}
                    </Text>
                    <Text size="xs" c="dimmed">
                        {recent[recent.length - 1]?.key}
                    </Text>
                </Group>
            )}
        </Stack>
    );
};

const Figures: React.FC<{ view: InsightsView }> = ({ view }) => {
    const { inventory } = view;

    return (
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="md">
            {inventory.libraries.length > 1 && (
                <Card title="By library">
                    <Bars
                        rows={inventory.libraries.map((library) => ({
                            label: `${library.label} · ${formatBytes(library.bytes)}`,
                            count: library.items,
                        }))}
                    />
                </Card>
            )}
            <Card
                title="Your ratings"
                rule={`${percent(view.inventory.coverage.rated, inventory.videos)} of videos rated`}
            >
                <Bars
                    rows={[5, 4, 3, 2, 1].map((star) => ({
                        label: `${star}★`,
                        count: inventory.ratings[star - 1] ?? 0,
                    }))}
                />
            </Card>
            <Card title="Coverage" rule="Videos">
                <Bars
                    rows={[
                        { label: "Rated", count: inventory.coverage.rated },
                        { label: "Watched", count: inventory.coverage.watched },
                        {
                            label: `With a ${facetLabel("performer").toLowerCase()}`,
                            count: inventory.coverage.withPerformer,
                        },
                        { label: "All videos", count: inventory.videos },
                    ]}
                />
            </Card>
            <Card title="Resolution" rule="Videos">
                <Bars
                    rows={inventory.resolutions.map((row) => ({
                        label: RESOLUTION_LABELS[row.key] ?? row.key,
                        count: row.count,
                    }))}
                />
            </Card>
            <Card title="Codec" rule="Videos">
                <Bars
                    rows={inventory.codecs.slice(0, 6).map((row) => ({
                        label: row.key.toUpperCase(),
                        count: row.count,
                    }))}
                />
            </Card>
            <Card title="Orientation">
                <Bars
                    rows={inventory.orientations.map((row) => ({
                        label: row.key.charAt(0).toUpperCase() + row.key.slice(1),
                        count: row.count,
                    }))}
                />
            </Card>
            <Card title="Saved per month" rule="By each file's own date; the last two years">
                <Columns months={inventory.savedByMonth} last={24} label="Items saved per month" />
            </Card>
            {inventory.recordedByYear.length > 0 && (
                <Card
                    title="Recorded per year"
                    rule={`From the items' own metadata, which ${percent(
                        inventory.recordedByYear.reduce((total, year) => total + year.count, 0),
                        inventory.videos + inventory.images
                    )} of them carry`}
                >
                    <Columns
                        months={inventory.recordedByYear}
                        last={30}
                        label="Items recorded per year"
                    />
                </Card>
            )}
        </SimpleGrid>
    );
};

const Headline: React.FC<{ view: InsightsView }> = ({ view }) => {
    const { inventory } = view;
    const average = averageRating(inventory.ratings);
    const cull = view.backlog.cull;
    // The friendly figure large, and the exact or explaining one under it (§14i).
    const figures: { value: string; label: string; detail?: string }[] = [
        { value: number(inventory.videos), label: "videos" },
        { value: number(inventory.images), label: "photos" },
        {
            value: backToBack(inventory.videoDurationMs),
            label: "back to back",
            // The exact hours under it, once it is in bigger units than hours.
            detail:
                backToBack(inventory.videoDurationMs) === hours(inventory.videoDurationMs)
                    ? undefined
                    : hours(inventory.videoDurationMs),
        },
        {
            value: formatBytes(inventory.bytes),
            label: "on disk",
            detail:
                cull && cull.items > 0 ? `${formatBytes(cull.bytes)} in 1–2★ videos` : undefined,
        },
        {
            value: percent(inventory.coverage.rated, inventory.videos),
            label: "videos rated",
            detail: average === null ? undefined : `averaging ${stars(average)}`,
        },
    ];

    return (
        <SimpleGrid cols={{ base: 2, sm: 3, md: 5 }} spacing="sm">
            {figures.map((figure) => (
                <Box key={figure.label} className={classes.headline}>
                    <span className={classes.headlineValue}>{figure.value}</span>
                    <span className={classes.headlineLabel}>{figure.label}</span>
                    {figure.detail && (
                        <span className={classes.headlineDetail}>{figure.detail}</span>
                    )}
                </Box>
            ))}
        </SimpleGrid>
    );
};

/**
 * What was put away, grouped by list, each with "Bring back" (§14i). A list of its own rather
 * than greyed rows on each card: an entry put away may no longer qualify for its card, and a
 * card whose every entry was put away is not drawn at all. Reached from the page's header, for
 * everything, and from a card's foot, for that card's.
 */
const PutAwayDialog: React.FC<{
    rows: InsightDismissedRow[];
    opened: boolean;
    onClose: () => void;
    title: string;
    /** Each list's rows under its title: for everything, not for one card's own. */
    grouped: boolean;
}> = ({ rows, opened, onClose, title, grouped }) => {
    const bringBack = useBringBackInsight();
    const groups = LIST_ORDER.map((list) => ({
        list,
        rows: rows.filter((row) => row.list === list),
    })).filter((group) => group.rows.length > 0);

    return (
        <Modal opened={opened} onClose={onClose} title={title} centered>
            <Stack gap="md">
                <Text size="sm" c="dimmed">
                    What you marked “Not interested”. Bring one back and it returns to its list, if
                    it still belongs there.
                </Text>
                {groups.length === 0 && <Text size="sm">Nothing put away.</Text>}
                {groups.map((group) => (
                    <Stack key={group.list} gap={2}>
                        {grouped && (
                            <span className={classes.eyebrow}>{LISTS[group.list].title}</span>
                        )}
                        {group.rows.map((row) => (
                            <Group key={row.tagId} gap="sm" wrap="nowrap" className={classes.row}>
                                <Face src={row.pictureUrl} favorite={row.favorite} />
                                <Anchor
                                    component={Link}
                                    prefetch={false}
                                    href={`/tags/${row.tagId}`}
                                    size="sm"
                                    className={classes.name}
                                >
                                    {row.name}
                                </Anchor>
                                <Button
                                    variant="subtle"
                                    color="brass"
                                    h={36}
                                    onClick={() =>
                                        bringBack.mutate({ list: group.list, tagId: row.tagId })
                                    }
                                >
                                    Bring back
                                </Button>
                            </Group>
                        ))}
                    </Stack>
                ))}
            </Stack>
        </Modal>
    );
};

/** Everything put away, from the page's header. */
const PutAway: React.FC<{ rows: InsightDismissedRow[] }> = ({ rows }) => {
    const [opened, setOpened] = useState(false);

    if (rows.length === 0 && !opened) return null;

    return (
        <>
            <Button
                variant="subtle"
                color="gray"
                size="compact-sm"
                onClick={() => setOpened(true)}
                disabled={rows.length === 0}
            >
                Put away ({number(rows.length)})
            </Button>
            <PutAwayDialog
                rows={rows}
                opened={opened}
                onClose={() => setOpened(false)}
                title="Put away"
                grouped
            />
        </>
    );
};

/** A card's own put away, at its foot: "2 put away", which opens them to bring back. */
const CardPutAway: React.FC<{ list: InsightListKind; rows: InsightDismissedRow[] }> = ({
    list,
    rows,
}) => {
    const [opened, setOpened] = useState(false);
    const own = rows.filter((row) => row.list === list);

    if (own.length === 0 && !opened) return null;

    return (
        <>
            <Group justify="flex-end" mt={4}>
                <Button
                    variant="subtle"
                    color="gray"
                    size="compact-sm"
                    onClick={() => setOpened(true)}
                    disabled={own.length === 0}
                >
                    {number(own.length)} put away
                </Button>
            </Group>
            <PutAwayDialog
                rows={own}
                opened={opened}
                onClose={() => setOpened(false)}
                title={`Put away from “${LISTS[list].title}”`}
                grouped={false}
            />
        </>
    );
};

// --- The page ---------------------------------------------------------------------------------

export const InsightsPage: React.FC = () => {
    const { data, isLoading, error, refetch } = useInsights();
    const refresh = useRefreshInsights();
    const refreshing = refresh.isPending || data?.refreshing === true;

    const freshness = (
        <Group gap={6} wrap="nowrap">
            <Text size="sm" c="dimmed">
                {refreshing
                    ? "Working it out…"
                    : data?.computedAt
                      ? `as of ${ago(data.computedAt)}`
                      : null}
            </Text>
            <Button
                variant="subtle"
                color="brass"
                size="compact-sm"
                onClick={() => refresh.mutate()}
                disabled={refreshing}
            >
                Refresh
            </Button>
            {data?.insights && <PutAway rows={data.insights.dismissed} />}
        </Group>
    );

    const view = data?.insights;

    return (
        <Stack gap="xl">
            <PagePlate eyebrow="This room" title="Insights" actions={freshness} />

            {isLoading && <PageLoader />}
            {error && (
                <LoadFailed error={error} what="your insights" onRetry={() => void refetch()} />
            )}

            {data && !view && (
                <EmptyState title={refreshing ? "Working out your insights" : "No insights yet"}>
                    {refreshing
                        ? "This runs in the background and takes a minute or two. The page fills in by itself."
                        : "They are worked out while nobody is using the site. Press Refresh to work them out now."}
                </EmptyState>
            )}

            {view && (
                <>
                    <Headline view={view} />

                    <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="md">
                        <TagCards view={view} />
                        {view.pairs.length > 0 && (
                            <Card
                                eyebrow={facetLabelPlural("performer")}
                                title="Stars collide"
                                rule={`Two favourites, or two who'd make "Maybe a favourite?", together however you rate them -- and any pair with ${INSIGHT_PAIR_HIGH_MIN} or more shared videos at 4–5★, half or more of those you rated`}
                            >
                                <Unfolding
                                    id="pairs"
                                    rows={view.pairs}
                                    render={(pair) => (
                                        <PairRow
                                            key={`${pair.a.tagId}:${pair.b.tagId}`}
                                            pair={pair}
                                            figure={ratedPairFigure}
                                        />
                                    )}
                                />
                            </Card>
                        )}
                        {view.frequentPairs.length > 0 && (
                            <Card
                                eyebrow={facetLabelPlural("performer")}
                                title="Together most often"
                                rule={`At least ${INSIGHT_PAIR_MIN_ITEMS} videos together, however you rate them`}
                            >
                                <Unfolding
                                    id="frequentPairs"
                                    rows={view.frequentPairs}
                                    render={(pair) => (
                                        <PairRow
                                            key={`${pair.a.tagId}:${pair.b.tagId}`}
                                            pair={pair}
                                            figure={frequentPairFigure}
                                        />
                                    )}
                                />
                            </Card>
                        )}
                        <KeywordCards view={view} />
                        <BacklogCard view={view} />
                    </SimpleGrid>

                    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
                        {ITEM_ORDER.filter((list) => view.items[list].items.length > 0).map(
                            (list) => (
                                <ItemCard key={list} list={list} strip={view.items[list]} />
                            )
                        )}
                    </SimpleGrid>

                    <Stack gap="sm">
                        <Title order={3} className={classes.section}>
                            The room in figures
                        </Title>
                        <Figures view={view} />
                    </Stack>
                </>
            )}
        </Stack>
    );
};
