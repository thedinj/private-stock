"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Anchor, Box, Button, Group, Select, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";

import {
    DEFAULT_CLEAR_OUT_SWITCHES,
    INSIGHT_FINGERPRINT_MIN_RATED,
    INSIGHT_KEYWORD_MIN_RATED,
    INSIGHT_MIN_RATED,
    INSIGHT_NETWORK_MIN_SHARED,
    INSIGHT_QUADRANT_MIN_VIDEOS,
    INSIGHT_TREEMAP_TILES,
    type InsightKeywordEntry,
    type InsightPerformerFigure,
    type InsightsView,
    type NameOrigin,
    clearOutFilterOf,
    keptMean,
    keptShare,
    nameOrigins,
    tasteBand,
} from "@private-stock/core";

import { HeartGlyph } from "@/components/media/Glyph";
import { HonoredPoint, TagMark } from "@/components/tags/TagMark";
import { TagScatter } from "@/components/tags/TagScatter";
import { useHonoredTags } from "@/lib/api/tags";
import { formatBytes } from "@/lib/dupeTriage";
import { facetLabel, facetLabelPlural } from "@/lib/facetLabels";
import { NAME_ORIGIN_LABELS } from "@/lib/filterWords";
import {
    type Corner,
    calendarLevels,
    calendarYear,
    cornerOf,
    levelOf,
    median,
    squarify,
    waffleCells,
} from "@/lib/insightCharts";

import {
    Card,
    MoreButton,
    Unfolding,
    number,
    percent,
    stars,
    useUnfolded,
    videos,
} from "./InsightPieces";
import classes from "./InsightCharts.module.scss";

/**
 * "At a glance" (§14i, chosen from a round of mockups 2026-12-09): the room drawn rather than
 * listed. Every chart is drawn from the snapshot as it is, and every mark that counts a set opens
 * it -- the rule the wall keeps (§14i "Every insight opens something you can act on").
 *
 * Colour by job: brass, verdigris, slate and oak tell categories apart; oxblood is kept for what
 * wants deleting or doing (1-2★, named but not tagged) and for hearts, as everywhere else. Every
 * colour has a word beside it, so nothing is said by colour alone.
 */

const HUE = {
    brass: "var(--mantine-color-brass-6)",
    verdigris: "var(--mantine-color-verdigris-5)",
    slate: "var(--mantine-color-slate-4)",
    oak: "var(--mantine-color-oak-4)",
    oxblood: "var(--mantine-color-oxblood-5)",
    well: "var(--mantine-color-dark-5)",
} as const;

/** "performer", as the room names the facet. */
const PERFORMER = (): string => facetLabel("performer").toLowerCase();

/** Rules as a `groups` address: each group's rules, matched as named. */
const groups = (...list: { match: "all" | "none"; rules: object[] }[]): string =>
    JSON.stringify(list);

const NO_PERFORMER = { match: "all" as const, rules: [{ t: "untagged", kind: "performer" }] };
const HAS_PERFORMER = { match: "none" as const, rules: [{ t: "untagged", kind: "performer" }] };
const NAMED_ONLY = { match: "all" as const, rules: [{ t: "nameOrigin", value: "namedOnly" }] };
const NOT_NAMED = { match: "none" as const, rules: [{ t: "nameOrigin", value: "namedOnly" }] };

/** A swatch, the colour beside its words. */
const Swatch: React.FC<{ color: string }> = ({ color }) => (
    <span className={classes.swatch} style={{ background: color }} aria-hidden />
);

/** A legend row that opens its set: swatch, words, figure. */
const LegendLink: React.FC<{
    color: string;
    label: string;
    figure: string;
    href?: string;
    /** A line under the label, in dimmed text: what the share is made of. */
    note?: string;
}> = ({ color, label, figure, href, note }) => (
    <div>
        <Group gap="xs" wrap="nowrap" className={classes.legendRow}>
            <Swatch color={color} />
            {href ? (
                <Anchor
                    component={Link}
                    prefetch={false}
                    href={href}
                    size="sm"
                    className={`${classes.grow} ${classes.legendLink}`}
                >
                    {label}
                </Anchor>
            ) : (
                <Text size="sm" className={classes.grow}>
                    {label}
                </Text>
            )}
            <Text size="sm" c="dimmed" className={classes.figure}>
                {figure}
            </Text>
        </Group>
        {note && (
            <Text size="xs" c="dimmed" className={classes.indent}>
                {note}
            </Text>
        )}
    </div>
);

// --- Coverage rings ----------------------------------------------------------------------------

const CoverageRings: React.FC<{ view: InsightsView }> = ({ view }) => {
    const { coverage, videos: total } = view.inventory;
    const rings = [
        {
            label: `With a ${PERFORMER()}`,
            done: coverage.withPerformer,
            color: HUE.brass,
            gap: "without one",
            href: videos({ groups: groups(NO_PERFORMER) }),
        },
        {
            label: "Rated",
            done: coverage.rated,
            color: HUE.verdigris,
            gap: "unrated",
            href: videos({ unrated: "yes" }),
        },
        {
            label: "Watched",
            done: coverage.watched,
            color: HUE.slate,
            gap: "never watched",
            href: videos({ watched: "no" }),
        },
        {
            label: "With a keyword",
            done: coverage.withKeyword,
            color: HUE.oak,
            gap: "without one",
            href: videos({
                groups: groups({ match: "all", rules: [{ t: "untagged", kind: "tag" }] }),
            }),
        },
    ];

    return (
        <Card title="Coverage" rule="Of your videos; each gap opens what is missing">
            <div className={classes.split}>
                <svg
                    viewBox="0 0 160 160"
                    className={classes.rings}
                    role="img"
                    aria-label="Coverage rings"
                >
                    {rings.map((ring, index) => {
                        const r = 70 - index * 16;
                        const length = 2 * Math.PI * r;
                        const share = total === 0 ? 0 : ring.done / total;

                        return (
                            <g key={ring.label} transform="rotate(-90 80 80)">
                                <circle
                                    cx={80}
                                    cy={80}
                                    r={r}
                                    fill="none"
                                    stroke={HUE.well}
                                    strokeWidth={11}
                                />
                                {share > 0 && (
                                    <circle
                                        cx={80}
                                        cy={80}
                                        r={r}
                                        fill="none"
                                        stroke={ring.color}
                                        strokeWidth={11}
                                        strokeLinecap="round"
                                        strokeDasharray={`${Math.max(0.5, share * length - 2)} ${length}`}
                                    />
                                )}
                            </g>
                        );
                    })}
                </svg>
                <Stack gap={6} className={classes.grow}>
                    {rings.map((ring) => (
                        <div key={ring.label}>
                            <Group gap="xs" wrap="nowrap">
                                <Swatch color={ring.color} />
                                <Text size="sm" className={classes.grow}>
                                    {ring.label}
                                </Text>
                                <Text size="sm" fw={600} className={classes.figure}>
                                    {percent(ring.done, total)}
                                </Text>
                            </Group>
                            {total - ring.done > 0 && (
                                <Anchor
                                    component={Link}
                                    prefetch={false}
                                    href={ring.href}
                                    size="xs"
                                    c="dimmed"
                                    className={classes.indent}
                                >
                                    {number(total - ring.done)} {ring.gap} →
                                </Anchor>
                            )}
                        </div>
                    ))}
                </Stack>
            </div>
        </Card>
    );
};

// --- Where names come from ---------------------------------------------------------------------

const ORIGIN_HUES: Record<NameOrigin, string> = {
    hand: HUE.brass,
    face: HUE.verdigris,
    onScreen: HUE.slate,
    filename: HUE.oak,
    namedOnly: HUE.oxblood,
};

/**
 * How much of a suggestion's share somebody confirmed: "1,204 confirmed by you, 310 by itself".
 * The slice is what found the name; this says how much of it was a person agreeing.
 */
const confirmedNote = (
    origin: NameOrigin,
    origins: InsightsView["inventory"]["nameOrigins"]
): string | undefined => {
    const confirmedOf: Partial<Record<NameOrigin, number>> = {
        face: origins.faceConfirmed,
        onScreen: origins.onScreenConfirmed,
        filename: origins.filenameConfirmed,
    };
    const confirmed = confirmedOf[origin];

    if (confirmed === undefined || origins[origin] === 0) return undefined;

    return `${number(confirmed)} confirmed by you, ${number(origins[origin] - confirmed)} by itself`;
};

const NameOrigins: React.FC<{ view: InsightsView }> = ({ view }) => {
    const { nameOrigins: origins, videos: total, coverage } = view.inventory;
    const named = nameOrigins.reduce((sum, origin) => sum + origins[origin], 0);
    const parts = [
        ...nameOrigins.map((origin) => ({
            key: origin as string,
            label: NAME_ORIGIN_LABELS[origin],
            value: origins[origin],
            note:
                origin === "namedOnly"
                    ? `A ${PERFORMER()} you have is named in its file name, title or on screen`
                    : confirmedNote(origin, origins),
            color: ORIGIN_HUES[origin],
            href: videos({
                groups: groups({ match: "all", rules: [{ t: "nameOrigin", value: origin }] }),
            }),
        })),
        {
            key: "nobody",
            label: "Nobody yet",
            value: Math.max(0, total - named),
            color: HUE.well,
            href: videos({ groups: groups(NO_PERFORMER, NOT_NAMED) }),
            note: undefined,
        },
    ];
    const r = 58;
    const length = 2 * Math.PI * r;
    let start = 0;

    return (
        <Card
            title="Where names come from"
            rule={`How each video got its first ${PERFORMER()}, or whether one is waiting for you to check`}
        >
            <div className={classes.split}>
                <svg
                    viewBox="0 0 160 160"
                    className={classes.rings}
                    role="img"
                    aria-label="Where names come from"
                >
                    <circle cx={80} cy={80} r={r} fill="none" stroke={HUE.well} strokeWidth={26} />
                    {total > 0 &&
                        parts.map((part) => {
                            const arc = (part.value / total) * length;
                            const dash = Math.max(0, arc - 2);
                            const offset = -start;

                            start += arc;

                            return dash <= 0 || part.key === "nobody" ? null : (
                                <circle
                                    key={part.key}
                                    cx={80}
                                    cy={80}
                                    r={r}
                                    fill="none"
                                    stroke={part.color}
                                    strokeWidth={26}
                                    strokeDasharray={`${dash} ${length}`}
                                    strokeDashoffset={offset}
                                    transform="rotate(-90 80 80)"
                                />
                            );
                        })}
                    <text x={80} y={80} textAnchor="middle" className={classes.donutValue}>
                        {percent(coverage.withPerformer + origins.namedOnly, total)}
                    </text>
                    <text x={80} y={98} textAnchor="middle" className={classes.donutLabel}>
                        have a name
                    </text>
                </svg>
                <Stack gap={2} className={classes.grow}>
                    {parts.map((part) => (
                        <LegendLink
                            key={part.key}
                            color={part.color}
                            label={part.label}
                            figure={percent(part.value, total)}
                            href={part.value > 0 ? part.href : undefined}
                            note={part.note}
                        />
                    ))}
                </Stack>
            </div>
        </Card>
    );
};

// --- Each library, how organised ---------------------------------------------------------------

const LibraryOrganised: React.FC<{ view: InsightsView }> = ({ view }) => {
    const libraries = view.inventory.libraries.filter((library) => library.videos > 0);

    if (libraries.length === 0) return null;

    const segments = [
        { key: "tagged", label: `With a ${PERFORMER()}`, color: HUE.verdigris },
        { key: "named", label: "Waiting for you to check", color: HUE.oxblood },
        { key: "nothing", label: "Nobody yet", color: HUE.well },
    ] as const;

    return (
        <Card title="Each library, how organised" rule="Its videos; each part opens its set">
            <Stack gap="sm">
                {libraries.map((library) => {
                    const values = {
                        tagged: library.withPerformer,
                        named: library.namedOnly,
                        nothing: Math.max(
                            0,
                            library.videos - library.withPerformer - library.namedOnly
                        ),
                    };
                    const href = {
                        tagged: videos({ root: library.rootId, groups: groups(HAS_PERFORMER) }),
                        named: videos({ root: library.rootId, groups: groups(NAMED_ONLY) }),
                        nothing: videos({
                            root: library.rootId,
                            groups: groups(NO_PERFORMER, NOT_NAMED),
                        }),
                    };

                    return (
                        <div key={library.rootId}>
                            <Group justify="space-between" gap="xs" wrap="nowrap">
                                <Text size="sm" truncate className={classes.grow}>
                                    {library.label}
                                </Text>
                                <Text size="xs" c="dimmed" className={classes.figure}>
                                    {percent(library.withPerformer, library.videos)} tagged ·{" "}
                                    {number(library.videos)}
                                </Text>
                            </Group>
                            <div className={classes.stack}>
                                {segments.map((segment) =>
                                    values[segment.key] > 0 ? (
                                        <Link
                                            key={segment.key}
                                            prefetch={false}
                                            href={href[segment.key]}
                                            className={classes.segment}
                                            style={{
                                                flexGrow: values[segment.key],
                                                background: segment.color,
                                            }}
                                            title={`${segment.label}: ${number(values[segment.key])}`}
                                            aria-label={`${library.label}, ${segment.label}: ${number(values[segment.key])}`}
                                        />
                                    ) : null
                                )}
                            </div>
                        </div>
                    );
                })}
                <Group gap="md">
                    {segments.map((segment) => (
                        <Group key={segment.key} gap={6} wrap="nowrap">
                            <Swatch color={segment.color} />
                            <Text size="xs" c="dimmed">
                                {segment.label}
                            </Text>
                        </Group>
                    ))}
                </Group>
            </Stack>
        </Card>
    );
};

// --- The taste funnel --------------------------------------------------------------------------

const TasteFunnel: React.FC<{ view: InsightsView }> = ({ view }) => {
    const { inventory } = view;
    const total = inventory.videos;
    const steps = [
        { label: "In the room", count: total, href: videos({}) },
        { label: "Opened", count: inventory.coverage.watched, href: videos({ watched: "yes" }) },
        { label: "Rated", count: inventory.coverage.rated, href: videos({ minRating: "1" }) },
        {
            label: "Rated 4–5★",
            count: (inventory.ratings[3] ?? 0) + (inventory.ratings[4] ?? 0),
            href: videos({ minRating: "4" }),
        },
        { label: "Hearted", count: inventory.coverage.hearted, href: videos({ favorite: "yes" }) },
        { label: "Clipped", count: inventory.coverage.clipped, href: "/clips" },
    ];

    return (
        <Card
            title="The taste funnel"
            rule="Your videos, from all of them to the ones you cut clips from"
        >
            <div className={classes.funnel}>
                {steps.map((step, index) => (
                    <Link
                        key={step.label}
                        prefetch={false}
                        href={step.href}
                        className={classes.funnelRow}
                    >
                        <Text size="sm" className={classes.funnelLabel}>
                            {step.label}
                        </Text>
                        <div className={classes.funnelTrack}>
                            <div
                                className={classes.funnelBar}
                                style={{
                                    width: `${total === 0 ? 0 : Math.max(0.5, (step.count / total) * 100)}%`,
                                    opacity: 1 - index * 0.1,
                                }}
                            />
                        </div>
                        <Text size="sm" className={classes.figure}>
                            {number(step.count)}
                            <span className={classes.dim}> · {percent(step.count, total)}</span>
                        </Text>
                    </Link>
                ))}
            </div>
        </Card>
    );
};

// --- Where the disk goes -----------------------------------------------------------------------

/** 1-2★ that stays: oxblood faded, so it reads as the same verdict, not the same errand. */
const KEPT_LOW = "color-mix(in oklab, var(--mantine-color-oxblood-5) 45%, var(--ps-surface))";

const DiskWaffle: React.FC<{ view: InsightsView }> = ({ view }) => {
    const disk = view.inventory.diskByRating;
    const total = disk.mid + disk.high + disk.unrated + disk.photos + (disk.low ?? 0);
    const inPile = Math.min(disk.lowInPile ?? 0, disk.low ?? 0);
    // The 1-2★ squares in two (§14i): what a send of Thin or worse would free, which opens the
    // pile itself, and what a keep holds back -- a favourite performer, clips, keywords or
    // somebody else's verdict -- which the Library cannot address on its own.
    const parts: {
        key: string;
        label: string;
        value: number;
        color: string;
        href?: string;
        note?: string;
    }[] = [
        ...(disk.low === null
            ? []
            : [
                  {
                      key: "low",
                      label: "1–2★ videos, ready to clear out",
                      value: inPile,
                      color: HUE.oxblood,
                      href: videos({ clearOut: clearOutFilterOf(DEFAULT_CLEAR_OUT_SWITCHES) }),
                  },
                  {
                      key: "lowKept",
                      label: "1–2★ videos, kept",
                      value: disk.low - inPile,
                      color: KEPT_LOW,
                      note: "By a favourite performer, clips, keywords or somebody else",
                  },
              ]),
        {
            key: "mid",
            label: disk.low === null ? "1–3★ videos" : "3★ videos",
            value: disk.mid,
            color: HUE.brass,
            href:
                disk.low === null
                    ? videos({ maxRating: "3" })
                    : videos({ minRating: "3", maxRating: "3" }),
        },
        {
            key: "high",
            label: "4–5★ videos",
            value: disk.high,
            color: HUE.verdigris,
            href: videos({ minRating: "4" }),
        },
        {
            key: "unrated",
            label: "Unrated videos",
            value: disk.unrated,
            color: HUE.slate,
            href: videos({ unrated: "yes" }),
        },
        {
            key: "photos",
            label: "Photos",
            value: disk.photos,
            color: HUE.oak,
            href: "/?view=grid&kind=image",
        },
    ];
    const cells = waffleCells(parts.map((part) => ({ key: part.key, value: part.value })));
    const colorOf = new Map(parts.map((part) => [part.key, part.color]));

    return (
        <Card
            title="Where the disk goes"
            rule="Each square is 1% of the room's size, by your rating"
        >
            <div className={classes.waffle} role="img" aria-label="Disk use by rating">
                {cells.map((key, index) => (
                    <span
                        key={index}
                        className={classes.cell}
                        style={{ background: colorOf.get(key) }}
                    />
                ))}
            </div>
            <Stack gap={2} mt="sm">
                {parts.map((part) => (
                    <LegendLink
                        key={part.key}
                        color={part.color}
                        label={part.label}
                        figure={`${formatBytes(part.value)} · ${percent(part.value, total)}`}
                        href={part.value > 0 ? part.href : undefined}
                        note={part.note}
                    />
                ))}
            </Stack>
        </Card>
    );
};

// --- Keywords against your average -------------------------------------------------------------

const KeywordLollipops: React.FC<{ view: InsightsView }> = ({ view }) => {
    const [all, setAll] = useUnfolded("keywords-chart");
    const { above, below, mean } = view.keywords;

    if (mean === null || above.length + below.length === 0) return null;

    const SHOWN = 6;
    const rows = [
        ...(all ? above : above.slice(0, SHOWN)),
        ...(all ? below : below.slice(0, SHOWN)).slice().reverse(),
    ];
    const reach = Math.max(0.1, ...rows.map((row) => Math.abs(row.score - mean)));
    const row = (keyword: InsightKeywordEntry): React.ReactNode => {
        const delta = keyword.score - mean;
        const up = delta > 0;
        const width = (Math.abs(delta) / reach) * 50;

        return (
            <Link
                key={keyword.tagId}
                prefetch={false}
                href={videos(
                    up
                        ? { tags: keyword.tagId, minRating: "4" }
                        : { tags: keyword.tagId, maxRating: "2" }
                )}
                className={classes.lolliRow}
                title={`${keyword.name}: ${stars(keyword.average)} over ${number(keyword.rated)} rated`}
            >
                <span className={classes.lolliName}>{keyword.name}</span>
                <span className={classes.lolliTrack}>
                    <span
                        className={classes.lolliStem}
                        style={{
                            left: up ? "50%" : `${50 - width}%`,
                            width: `${width}%`,
                            background: up ? HUE.verdigris : HUE.oxblood,
                        }}
                    />
                    <span
                        className={classes.lolliDot}
                        style={{
                            left: `${up ? 50 + width : 50 - width}%`,
                            background: up ? HUE.verdigris : HUE.oxblood,
                        }}
                    />
                </span>
                <span className={classes.figure}>{stars(keyword.average)}</span>
            </Link>
        );
    };

    return (
        <Card
            eyebrow={facetLabelPlural("tag")}
            title="Keywords against your average"
            rule={`At least ${INSIGHT_KEYWORD_MIN_RATED} rated; the line is your average of ${stars(mean)} across videos with any keyword, which Clearing out keeps alike. Above opens their 4–5★ videos, below their 1–2★`}
        >
            <Stack gap={0}>
                {rows.map(row)}
                {(above.length > SHOWN || below.length > SHOWN) && (
                    <MoreButton
                        all={all}
                        total={above.length + below.length}
                        onToggle={() => setAll(!all)}
                    />
                )}
            </Stack>
        </Card>
    );
};

// --- Taste quadrant ----------------------------------------------------------------------------

const CORNERS: Record<Corner, { label: string; says: string }> = {
    gems: { label: "Hidden gems", says: "Few videos, rated well" },
    core: { label: "Core", says: "Many videos, rated well" },
    overstock: { label: "Overstock", says: "Many videos, rated less" },
    shrug: { label: "Shrug", says: "Few videos, rated less" },
};

/** Up: the share of the 3★+ ratings at 4-5★, a quarter to a rule. */
const SHARES = {
    min: 0,
    max: 1,
    ticks: [0, 0.25, 0.5, 0.75, 1].map((share) => ({
        value: share,
        label: `${Math.round(share * 100)}%`,
    })),
};

const TasteQuadrant: React.FC<{ view: InsightsView }> = ({ view }) => {
    const [corner, setCorner] = useState<Corner | null>(null);
    const [picked, setPicked] = useState<string | null>(null);
    const [hovered, setHovered] = useState<string | null>(null);
    const yourShare = keptShare(view.inventory.ratings);
    // Read from the 3★+ ratings alone (§14i): Clearing out takes a non-favourite's 1-2★ away
    // and keeps a favourite's, so a share of everything rated moved everyone else up the chart.
    const points = useMemo(
        () =>
            view.performerFigures.top
                .map((figure) => {
                    const count =
                        (figure.ratings[2] ?? 0) +
                        (figure.ratings[3] ?? 0) +
                        (figure.ratings[4] ?? 0);
                    const high = (figure.ratings[3] ?? 0) + (figure.ratings[4] ?? 0);
                    const share = count === 0 ? 0 : high / count;

                    return {
                        ...figure,
                        id: figure.tagId,
                        value: share,
                        rated: count,
                        high,
                        share,
                    };
                })
                .filter(
                    (point) =>
                        point.videos >= INSIGHT_QUADRANT_MIN_VIDEOS &&
                        point.rated >= INSIGHT_MIN_RATED
                ),
        [view.performerFigures.top]
    );

    if (points.length < 4 || yourShare === null) return null;

    const split = {
        videos: median(points.map((point) => point.videos)),
        share: yourShare,
    };
    const counts = Object.fromEntries(
        (Object.keys(CORNERS) as Corner[]).map((key) => [
            key,
            points.filter((point) => cornerOf(point.videos, point.share, split) === key),
        ])
    ) as Record<Corner, typeof points>;
    const chosen = points.find((point) => point.tagId === picked);

    return (
        <Card
            eyebrow={facetLabelPlural("performer")}
            title="Taste quadrant"
            rule={`Each dot is one with ${INSIGHT_QUADRANT_MIN_VIDEOS}+ videos, ${INSIGHT_MIN_RATED}+ rated 3★ or more: across, how many videos (log scale); up, how many of those 3★+ you rated 4–5★. The lines are the middle count and your own share, ${percent(split.share, 1)}. 1–2★ count for nobody, so clearing them out moves no one. Favourites in red, honours crowned`}
        >
            <TagScatter
                points={points}
                height={300}
                values={SHARES}
                across={{ from: Math.min(...points.map((point) => point.videos)) }}
                label="Taste quadrant"
                describe={(point) =>
                    `${point.name}: ${point.videos} videos, ${point.high} of ${point.rated} rated 3★+ at 4–5★`
                }
                active={hovered ?? picked}
                dim={(point) =>
                    corner !== null && cornerOf(point.videos, point.share, split) !== corner
                }
                onHover={(point) => setHovered(point?.id ?? null)}
                onPick={(point) => setPicked(point.id)}
                underlay={({ x, y, left, right, top, bottom }) => (
                    <>
                        <line
                            x1={x(split.videos)}
                            x2={x(split.videos)}
                            y1={top}
                            y2={bottom}
                            className={classes.axis}
                        />
                        <line
                            x1={left}
                            x2={right}
                            y1={y(split.share)}
                            y2={y(split.share)}
                            className={classes.axis}
                        />
                        <text x={left + 6} y={top + 12} className={classes.cornerLabel}>
                            Hidden gems
                        </text>
                        <text
                            x={right - 6}
                            y={top + 12}
                            textAnchor="end"
                            className={classes.cornerLabel}
                        >
                            Core
                        </text>
                        <text x={left + 6} y={bottom - 6} className={classes.cornerLabel}>
                            Shrug
                        </text>
                        <text
                            x={right - 6}
                            y={bottom - 6}
                            textAnchor="end"
                            className={classes.cornerLabel}
                        >
                            Overstock
                        </text>
                    </>
                )}
                callout={(point) => (
                    <>
                        <Text size="sm">
                            <TagMark tagId={point.tagId} favorite={point.favorite} /> {point.name}
                        </Text>
                        <Text size="xs" c="dimmed">
                            {number(point.videos)} videos · {percent(point.high, point.rated)} at
                            4–5★
                        </Text>
                    </>
                )}
            />
            <Text size="sm" mih={24} mt={4}>
                {chosen ? (
                    <>
                        <Anchor component={Link} prefetch={false} href={`/tags/${chosen.tagId}`}>
                            <TagMark tagId={chosen.tagId} favorite={chosen.favorite} />{" "}
                            {chosen.name}
                        </Anchor>{" "}
                        <Text span c="dimmed" size="sm">
                            {number(chosen.videos)} videos · {chosen.high} of {chosen.rated} 3★+ at
                            4–5★
                        </Text>
                    </>
                ) : (
                    <Text span c="dimmed" size="sm">
                        Tap a dot to name it, or a corner to list it.
                    </Text>
                )}
            </Text>
            <Group gap={6} mt="xs">
                {(["gems", "core", "overstock", "shrug"] as Corner[]).map((key) => (
                    <Button
                        key={key}
                        size="compact-sm"
                        variant={corner === key ? "filled" : "default"}
                        color="brass"
                        onClick={() => setCorner(corner === key ? null : key)}
                        title={CORNERS[key].says}
                    >
                        {CORNERS[key].label} · {counts[key].length}
                    </Button>
                ))}
            </Group>
            {corner && (
                <Box mt="xs">
                    <Text size="xs" c="dimmed" mb={4}>
                        {CORNERS[corner].says}
                    </Text>
                    <Unfolding
                        id={`quadrant-${corner}`}
                        rows={[...counts[corner]].sort(
                            (a, b) => b.share - a.share || b.videos - a.videos
                        )}
                        render={(point) => (
                            <Group
                                key={point.tagId}
                                gap="sm"
                                wrap="nowrap"
                                className={classes.listRow}
                            >
                                <Anchor
                                    component={Link}
                                    prefetch={false}
                                    href={`/tags/${point.tagId}`}
                                    size="sm"
                                    className={`${classes.grow} ${classes.legendLink}`}
                                >
                                    <TagMark tagId={point.tagId} favorite={point.favorite} />{" "}
                                    {point.name}
                                </Anchor>
                                <Text size="sm" c="dimmed" className={classes.figure}>
                                    {percent(point.high, point.rated)} at 4–5★ ·{" "}
                                    {number(point.videos)}
                                </Text>
                            </Group>
                        )}
                    />
                </Box>
            )}
        </Card>
    );
};

// --- Loved against disliked --------------------------------------------------------------------

/** 1★ to 5★: oxblood through a neutral 3★ to verdigris, the two poles of the diverging scale. */
const STAR_HUES = [
    HUE.oxblood,
    "color-mix(in oklab, var(--mantine-color-oxblood-5) 55%, var(--ps-surface))",
    "var(--mantine-color-dark-3)",
    "color-mix(in oklab, var(--mantine-color-verdigris-5) 55%, var(--ps-surface))",
    HUE.verdigris,
];

type LikertRow = InsightPerformerFigure & {
    rated: number;
    shares: number[];
    left: number;
    right: number;
};

/** One group's bars, on the scale both groups share so a bar compares across them. */
const LikertRows: React.FC<{ id: string; rows: LikertRow[]; reachLeft: number; span: number }> = ({
    id,
    rows,
    reachLeft,
    span,
}) => {
    const at = (share: number): string => `${(share / span) * 100}%`;

    return (
        <>
            <div className={classes.likertHead} aria-hidden>
                <span />
                <span className={classes.likertAxis}>
                    <span style={{ width: at(reachLeft) }}>← 1–2★</span>
                    <span>4–5★ →</span>
                </span>
                <span>Rated</span>
            </div>
            <Unfolding
                id={id}
                shown={id === "fingerprints-favourites" ? 6 : 10}
                rows={rows}
                render={(row) => {
                    let start = reachLeft - row.left;

                    return (
                        <div key={row.tagId} className={classes.likertRow}>
                            <Anchor
                                component={Link}
                                prefetch={false}
                                href={`/tags/${row.tagId}`}
                                size="sm"
                                className={classes.printName}
                            >
                                <TagMark tagId={row.tagId} favorite={row.favorite} /> {row.name}
                            </Anchor>
                            <div className={classes.likertTrack}>
                                <span
                                    className={classes.likertCentre}
                                    style={{ left: at(reachLeft) }}
                                />
                                {row.shares.map((share, index) => {
                                    const left = start;
                                    start += share;
                                    if (share === 0) return null;
                                    const label = `${row.name}, ${index + 1}★: ${number(row.ratings[index]!)} (${Math.round(share * 100)}%)`;

                                    return (
                                        <Link
                                            key={index}
                                            prefetch={false}
                                            href={videos({
                                                tags: row.tagId,
                                                minRating: String(index + 1),
                                                maxRating: String(index + 1),
                                            })}
                                            className={classes.likertPart}
                                            style={{
                                                left: at(left),
                                                width: at(share),
                                                background: STAR_HUES[index],
                                            }}
                                            title={label}
                                            aria-label={label}
                                        />
                                    );
                                })}
                            </div>
                            <Text size="sm" className={classes.figure} ta="right">
                                {number(row.rated)}
                            </Text>
                        </div>
                    );
                }}
            />
        </>
    );
};

/**
 * Each performer's ratings as one 100% bar around a centre line: 1-2★ to its left, 4-5★ to its
 * right, 3★ straddling it (§14i "Loved against disliked"). Every row is shares, so rows compare;
 * the centre sits where the furthest-reaching rows on either side leave it, so no width is spent
 * on a side nobody reaches.
 *
 * **Favourites and everyone else apart** (2026-12-21): the left half does not mean the same
 * thing for both. A favourite's 1-2★ are kept -- everything of theirs is, and the duds are rated
 * down -- while anyone else's are what Clearing out sends, so theirs drains as the pile goes.
 * Mixed, a favourite read as worse than people whose duds were already gone.
 */
const LovedAgainstDisliked: React.FC<{ view: InsightsView }> = ({ view }) => {
    const rows = view.performerFigures.top
        .map((figure): LikertRow => {
            const rated = figure.ratings.reduce((sum, n) => sum + n, 0);
            const shares = figure.ratings.map((n) => (rated === 0 ? 0 : n / rated));

            return {
                ...figure,
                rated,
                shares,
                left: shares[0]! + shares[1]! + shares[2]! / 2,
                right: shares[3]! + shares[4]! + shares[2]! / 2,
            };
        })
        .filter((figure) => figure.rated >= INSIGHT_FINGERPRINT_MIN_RATED)
        .sort((a, b) => b.rated - a.rated || a.name.localeCompare(b.name));

    if (rows.length === 0) return null;

    const reachLeft = Math.max(...rows.map((row) => row.left));
    const span = reachLeft + Math.max(...rows.map((row) => row.right));
    const favourites = rows.filter((row) => row.favorite);
    const others = rows.filter((row) => !row.favorite);

    return (
        <Card
            eyebrow={facetLabelPlural("performer")}
            title="Loved against disliked"
            rule={`Each with ${INSIGHT_FINGERPRINT_MIN_RATED}+ rated, most rated first: 1–2★ left of the line, 4–5★ right of it. Each part opens those videos`}
        >
            {favourites.length > 0 && (
                <Box mb="md">
                    <Text size="sm" fw={600}>
                        Favourites
                    </Text>
                    <Text size="xs" c="dimmed" mb={4}>
                        Their 1–2★ are kept: the duds of someone you love.
                    </Text>
                    <LikertRows
                        id="fingerprints-favourites"
                        rows={favourites}
                        reachLeft={reachLeft}
                        span={span}
                    />
                </Box>
            )}
            {others.length > 0 && (
                <Box>
                    <Text size="sm" fw={600}>
                        Everyone else
                    </Text>
                    <Text size="xs" c="dimmed" mb={4}>
                        Their 1–2★ are what Clearing out sends, so this side empties as you clear.
                    </Text>
                    <LikertRows id="fingerprints" rows={others} reachLeft={reachLeft} span={span} />
                </Box>
            )}
            <Group gap="sm" mt="xs" className={classes.dim}>
                {STAR_HUES.map((hue, index) => (
                    <Group key={index} gap={4} wrap="nowrap">
                        <Swatch color={hue} />
                        <Text size="xs">{index + 1}★</Text>
                    </Group>
                ))}
            </Group>
        </Card>
    );
};

// --- Treemap -----------------------------------------------------------------------------------

const BAND_HUES = {
    above: HUE.verdigris,
    near: HUE.brass,
    below: HUE.oxblood,
    none: HUE.oak,
} as const;

const Treemap: React.FC<{ view: InsightsView }> = ({ view }) => {
    const { ref, width } = useElementSize();
    const honoredTags = useHonoredTags();
    // Taste from what is kept (§14i): a clear-out recolours nobody.
    const mean = keptMean(view.inventory.ratings);
    const top = view.performerFigures.top.slice(0, INSIGHT_TREEMAP_TILES);
    const shownVideos = top.reduce((sum, figure) => sum + figure.videos, 0);
    const tiles = [
        ...top.map((figure) => ({
            key: figure.tagId,
            label: figure.name,
            favorite: figure.favorite,
            honored: honoredTags.has(figure.tagId),
            value: figure.videos,
            color: BAND_HUES[tasteBand(figure.ratings, mean) ?? "none"],
            href: `/tags/${figure.tagId}` as string | null,
            dark: false,
        })),
        {
            key: "others",
            label: "Everyone else",
            favorite: false,
            honored: false,
            value: Math.max(0, view.performerFigures.totalVideos - shownVideos),
            color: HUE.well,
            href: null,
            dark: true,
        },
        {
            key: "untagged",
            label: `No ${PERFORMER()}`,
            favorite: false,
            honored: false,
            value: view.backlog.noPerformer,
            color: "var(--mantine-color-dark-4)",
            href: videos({ groups: groups(NO_PERFORMER) }),
            dark: true,
        },
    ]
        .filter((tile) => tile.value > 0)
        .sort((a, b) => b.value - a.value);
    const height = width < 500 ? 280 : 340;
    const rects =
        width > 0
            ? squarify(
                  tiles.map((tile) => tile.value),
                  width,
                  height
              )
            : [];

    if (top.length === 0) return null;

    return (
        <Card
            eyebrow={facetLabelPlural("performer")}
            title="Your library as a treemap"
            rule={`Area is videos. Colour is their 3★+ ratings against yours${mean === null ? "" : ` (${stars(mean)})`}: only what you keep counts, so clearing out recolours nobody. A heart is a favourite, a crowned one your honours. A video with two counts for both`}
        >
            <div ref={ref} className={classes.treemap} style={{ height }}>
                {rects.map((rect, index) => {
                    const tile = tiles[index];

                    if (!tile) return null;

                    const label = rect.w > 64 && rect.h > 30;
                    const style = {
                        left: rect.x,
                        top: rect.y,
                        width: Math.max(0, rect.w - 2),
                        height: Math.max(0, rect.h - 2),
                        background: tile.color,
                        // Text that reads on the tile: light on the two dark ones.
                        color: tile.dark ? "var(--mantine-color-text)" : undefined,
                    };
                    // On a plate, since red and gold are lost on the tiles' own red and brass.
                    const crown = tile.honored && (
                        <span className={classes.tileCrown}>
                            <HeartGlyph size={14} mark="honored" />
                        </span>
                    );
                    const body = label ? (
                        <>
                            <span className={classes.tileName}>
                                {crown ||
                                    (tile.favorite && (
                                        <span className={classes.tileHeart}>
                                            <HeartGlyph size={12} />
                                        </span>
                                    ))}
                                {tile.label}
                            </span>
                            <span className={classes.tileCount}>{number(tile.value)}</span>
                        </>
                    ) : (
                        // Too small for a name, but not for who it is.
                        rect.w > 38 && rect.h > 34 && crown
                    );
                    const mark = tile.honored ? ", honoured" : tile.favorite ? ", a favourite" : "";
                    const title = `${tile.label}${mark}: ${number(tile.value)} videos`;

                    return tile.href ? (
                        <Link
                            key={tile.key}
                            prefetch={false}
                            href={tile.href}
                            className={classes.tile}
                            style={style}
                            title={title}
                            aria-label={title}
                        >
                            {body}
                        </Link>
                    ) : (
                        <div key={tile.key} className={classes.tile} style={style} title={title}>
                            {body}
                        </div>
                    );
                })}
            </div>
            <Group gap="md" mt="xs">
                {(
                    [
                        ["above", "Above your average"],
                        ["near", "Near it"],
                        ["below", "Below it"],
                        ["none", "Too few rated 3★+"],
                    ] as const
                ).map(([band, label]) => (
                    <Group key={band} gap={6} wrap="nowrap">
                        <Swatch color={BAND_HUES[band]} />
                        <Text size="xs" c="dimmed">
                            {label}
                        </Text>
                    </Group>
                ))}
            </Group>
        </Card>
    );
};

// --- Co-star network ---------------------------------------------------------------------------

const CoStarNetwork: React.FC<{ view: InsightsView }> = ({ view }) => {
    const { ref, width } = useElementSize();
    const [picked, setPicked] = useState<string | null>(null);
    const honored = useHonoredTags();
    const { nodes, edges } = view.network;

    if (nodes.length < 3) return null;

    const height = Math.min(480, Math.max(320, width * 0.62));
    const maxVideos = Math.max(1, ...nodes.map((node) => node.videos));
    const at = new Map(nodes.map((node) => [node.tagId, node]));
    const degree = new Map<string, number>();

    for (const edge of edges) {
        degree.set(edge.a, (degree.get(edge.a) ?? 0) + edge.videos);
        degree.set(edge.b, (degree.get(edge.b) ?? 0) + edge.videos);
    }

    const labelled = new Set(
        [...nodes]
            .sort((a, b) => (degree.get(b.tagId) ?? 0) - (degree.get(a.tagId) ?? 0))
            .slice(0, 8)
            .map((node) => node.tagId)
    );
    const px = (node: { x: number }): number => 16 + node.x * (width - 32);
    const py = (node: { y: number }): number => 16 + node.y * (height - 32);
    const radius = (videos: number): number => 4 + 9 * Math.sqrt(videos / maxVideos);
    const chosen = picked ? at.get(picked) : undefined;
    const partners = chosen
        ? edges
              .filter((edge) => edge.a === chosen.tagId || edge.b === chosen.tagId)
              .map((edge) => ({
                  other: at.get(edge.a === chosen.tagId ? edge.b : edge.a),
                  videos: edge.videos,
              }))
              .sort((a, b) => b.videos - a.videos)
        : [];

    return (
        <Card
            eyebrow={facetLabelPlural("performer")}
            title="Co-star network"
            rule={`Who appears with whom: a line is ${INSIGHT_NETWORK_MIN_SHARED}+ shared videos, thicker for more. Favourites red, honours crowned, stars brass; tap one to see their pairs`}
            className={classes.wideOnly}
        >
            <div ref={ref} className={classes.plot}>
                {width > 0 && (
                    <svg width={width} height={height} role="img" aria-label="Co-star network">
                        {edges.map((edge) => {
                            const a = at.get(edge.a);
                            const b = at.get(edge.b);

                            if (!a || !b) return null;

                            const lit = !picked || edge.a === picked || edge.b === picked;

                            return (
                                <line
                                    key={`${edge.a}:${edge.b}`}
                                    x1={px(a)}
                                    y1={py(a)}
                                    x2={px(b)}
                                    y2={py(b)}
                                    stroke={HUE.slate}
                                    strokeOpacity={lit ? 0.6 : 0.1}
                                    strokeWidth={1 + Math.log2(edge.videos)}
                                />
                            );
                        })}
                        {nodes.map((node) => (
                            <g
                                key={node.tagId}
                                className={classes.dot}
                                data-lit={
                                    !picked ||
                                    picked === node.tagId ||
                                    partners.some((partner) => partner.other?.tagId === node.tagId)
                                }
                                role="button"
                                tabIndex={0}
                                aria-label={`${node.name}, ${node.videos} videos${honored.has(node.tagId) ? ", honoured" : ""}`}
                                onClick={() => setPicked(picked === node.tagId ? null : node.tagId)}
                                onKeyDown={(event) => {
                                    if (event.key === "Enter" || event.key === " ") {
                                        setPicked(picked === node.tagId ? null : node.tagId);
                                    }
                                }}
                            >
                                <circle
                                    cx={px(node)}
                                    cy={py(node)}
                                    r={radius(node.videos)}
                                    fill={
                                        node.favorite
                                            ? HUE.oxblood
                                            : node.star
                                              ? HUE.brass
                                              : HUE.oak
                                    }
                                    className={classes.dotMark}
                                />
                                {/* On the circle's edge, not in its place: its size is their videos. */}
                                {honored.has(node.tagId) && (
                                    <HonoredPoint
                                        x={px(node) + radius(node.videos) * 0.7 + 4}
                                        y={py(node) + radius(node.videos) * 0.7 + 4}
                                        size={14}
                                        plate
                                    />
                                )}
                                {(labelled.has(node.tagId) || picked === node.tagId) && (
                                    <text
                                        x={px(node)}
                                        y={py(node) - radius(node.videos) - 4}
                                        textAnchor="middle"
                                        className={classes.nodeLabel}
                                    >
                                        {node.name}
                                    </text>
                                )}
                            </g>
                        ))}
                    </svg>
                )}
            </div>
            {chosen ? (
                <Stack gap={2} mt={4}>
                    <Anchor
                        component={Link}
                        prefetch={false}
                        href={`/tags/${chosen.tagId}`}
                        size="sm"
                        fw={600}
                    >
                        <TagMark tagId={chosen.tagId} favorite={chosen.favorite} /> {chosen.name}
                    </Anchor>
                    {partners.map(({ other, videos: shared }) =>
                        other ? (
                            <Anchor
                                key={other.tagId}
                                component={Link}
                                prefetch={false}
                                href={videos({ tags: `${chosen.tagId},${other.tagId}` })}
                                size="sm"
                            >
                                with <TagMark tagId={other.tagId} favorite={other.favorite} />{" "}
                                {other.name} · {number(shared)} together
                            </Anchor>
                        ) : null
                    )}
                </Stack>
            ) : null}
        </Card>
    );
};

// --- Saved, day by day -------------------------------------------------------------------------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LEVEL_FILL = [
    HUE.well,
    "color-mix(in srgb, var(--mantine-color-brass-6) 30%, var(--ps-surface))",
    "color-mix(in srgb, var(--mantine-color-brass-6) 55%, var(--ps-surface))",
    "color-mix(in srgb, var(--mantine-color-brass-6) 80%, var(--ps-surface))",
    "var(--mantine-color-brass-5)",
];

const SavedCalendar: React.FC<{ view: InsightsView }> = ({ view }) => {
    const byDay = view.inventory.savedByDay;
    const years = [...new Set(byDay.map((row) => row.key.slice(0, 4)))].sort().reverse();
    const [year, setYear] = useState(years[0] ?? null);
    const scroller = useRef<HTMLDivElement>(null);
    const counts = useMemo(() => new Map(byDay.map((row) => [row.key, row.count])), [byDay]);
    const days = useMemo(() => (year ? calendarYear(Number(year), counts) : []), [year, counts]);
    const thresholds = useMemo(() => calendarLevels(days.map((day) => day.count)), [days]);

    // A phone sees the end of the year first, where the latest saving is; the rest scrolls.
    useEffect(() => {
        const element = scroller.current;

        if (element) element.scrollLeft = element.scrollWidth;
    }, [year]);

    if (!year) return null;

    const total = days.reduce((sum, day) => sum + day.count, 0);
    const busiest = days.reduce<{ day: string; count: number }>(
        (best, day) => (day.count > best.count ? day : best),
        { day: "", count: 0 }
    );

    return (
        <Card
            title="Saved, day by day"
            rule="Videos by the day their file was saved (the file's own date, UTC). Each day opens what was saved then"
        >
            <Group justify="space-between" mb="xs" gap="xs">
                <Text size="sm" c="dimmed">
                    {number(total)} videos in {year}
                    {busiest.count > 0 && ` · busiest ${busiest.day}, ${number(busiest.count)}`}
                </Text>
                {years.length > 1 && (
                    <Select
                        size="xs"
                        w={100}
                        aria-label="Year"
                        allowDeselect={false}
                        data={years}
                        value={year}
                        onChange={(value) => value && setYear(value)}
                    />
                )}
            </Group>
            <div ref={scroller} className={classes.calendarScroll}>
                <div className={classes.calendar}>
                    {MONTHS.map((month, index) => {
                        const first = days.find(
                            (day) => day.day.slice(5, 7) === String(index + 1).padStart(2, "0")
                        );

                        return first ? (
                            <span
                                key={month}
                                className={classes.calendarMonth}
                                style={{ gridColumn: first.week + 1 }}
                            >
                                {month}
                            </span>
                        ) : null;
                    })}
                    {days.map((day) => {
                        const title = `${day.day}: ${number(day.count)} saved`;
                        const style = {
                            gridColumn: day.week + 1,
                            gridRow: day.weekday + 2,
                            background: LEVEL_FILL[levelOf(day.count, thresholds)],
                        };

                        return day.count > 0 ? (
                            <Link
                                key={day.day}
                                prefetch={false}
                                href={videos({
                                    groups: JSON.stringify([
                                        {
                                            match: "all",
                                            rules: [{ t: "saved", from: day.day, to: day.day }],
                                        },
                                    ]),
                                })}
                                className={classes.day}
                                style={style}
                                title={title}
                                aria-label={title}
                            />
                        ) : (
                            <span
                                key={day.day}
                                className={classes.day}
                                style={style}
                                title={title}
                            />
                        );
                    })}
                </div>
            </div>
            <Group gap={6} mt="xs" justify="flex-end">
                <Text size="xs" c="dimmed">
                    Fewer
                </Text>
                {LEVEL_FILL.map((fill) => (
                    <Swatch key={fill} color={fill} />
                ))}
                <Text size="xs" c="dimmed">
                    More
                </Text>
            </Group>
        </Card>
    );
};

// --- The band ----------------------------------------------------------------------------------

/** The charts, between the headline and the wall of lists. */
export const AtAGlance: React.FC<{ view: InsightsView }> = ({ view }) => (
    <Stack gap="sm">
        <Title order={3} className={classes.section}>
            At a glance
        </Title>
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="md">
            <CoverageRings view={view} />
            <NameOrigins view={view} />
            <TasteFunnel view={view} />
            <DiskWaffle view={view} />
            <LibraryOrganised view={view} />
            <KeywordLollipops view={view} />
        </SimpleGrid>
        <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
            <TasteQuadrant view={view} />
            <Treemap view={view} />
            <LovedAgainstDisliked view={view} />
            <CoStarNetwork view={view} />
        </SimpleGrid>
        <SavedCalendar view={view} />
    </Stack>
);
