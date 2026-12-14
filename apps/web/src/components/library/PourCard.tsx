"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Box, Button, Group, Text } from "@mantine/core";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { Pour, PourItem, PourReason, PourResponse } from "@private-stock/core";

import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { openFullScreenMode } from "@/lib/fullScreenEntry";
import { DEFAULT_VIEW, type LibraryView } from "@/lib/libraryQuery";
import { usePlayFromTop } from "@/lib/playFromTop";
import { rememberShelf } from "@/lib/returnTo";
import { TASTING_PATH } from "@/lib/showcase/set";
import { forgetTastingPosition } from "@/lib/tasting/restore";

import classes from "./PourCard.module.scss";

/**
 * Each lens's tick, from the theme's own colours (§14j), a hue for each family of lenses -- by look,
 * by a tag, by your history, by what the library has learnt, and chance -- and a lightness for
 * each lens in it, so two of a family in one pour stay apart, for colour-blind eyes too. `started`
 * is only in pours dealt before 2026-12-10.
 */
const TICK: Record<PourReason, string> = {
    look: "var(--mantine-color-verdigris-4)",
    drift: "var(--mantine-color-verdigris-7)",
    performer: "var(--mantine-color-slate-3)",
    pairing: "var(--mantine-color-slate-6)",
    latelyLoved: "var(--mantine-color-slate-1)",
    source: "var(--mantine-color-slate-8)",
    tag: "var(--mantine-color-slate-5)",
    neverOpened: "var(--mantine-color-brass-4)",
    newlyNamed: "var(--mantine-color-brass-7)",
    stranger: "var(--mantine-color-brass-1)",
    lovedNotLately: "var(--mantine-color-oxblood-3)",
    secondChance: "var(--mantine-color-oxblood-6)",
    chance: "var(--mantine-color-oak-8)",
    started: "var(--mantine-color-oak-3)",
};

/** A title for the legend, shortened: the legend is one line on a phone. */
const short = (title: string): string => (title.length > 36 ? `${title.slice(0, 34)}…` : title);

/** "a and b", "a, b and c". */
const listed = (names: string[]): string =>
    names.length <= 1
        ? (names[0] ?? "")
        : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** The names an item was poured for, each once, in the order poured. */
const namesOf = (items: PourItem[]): string[] => [
    ...new Set(items.flatMap((item) => item.tagName ?? [])),
];

/** The legend's words for a reason, with how many of the pour it gave. */
const legendLabel = (reason: PourReason, items: PourItem[]): string => {
    const count = items.length;
    const names = namesOf(items);
    const like = items.find((item) => item.likeTitle !== null)?.likeTitle;

    switch (reason) {
        case "look":
            return like ? `${count} that look like “${short(like)}”` : `${count} alike by look`;
        case "drift":
            return like ? `${count} drifting from “${short(like)}”` : `${count} drifting by look`;
        case "neverOpened":
            return `${count} never opened`;
        case "lovedNotLately":
            return `${count} loved, not seen lately`;
        case "performer":
        case "source":
        case "tag":
            return names.length > 0 ? `${count} from ${listed(names)}` : `${count} from one tag`;
        case "pairing": {
            const pair = items.find((item) => item.pairTagName !== null)?.pairTagName;

            return names.length > 0 && pair
                ? `${count} with ${names[0]} and ${pair}`
                : `${count} from a pairing`;
        }
        case "latelyLoved":
            return names.length > 0
                ? `${count} more from ${listed(names)}, loved lately`
                : `${count} loved lately`;
        case "secondChance":
            return `${count} for a second chance`;
        case "newlyNamed":
            return `${count} newly named`;
        case "stranger":
            return `${count} with someone not yet named`;
        case "started":
            return `${count} started, not finished`;
        case "chance":
            return `${count} at random`;
    }
};

/** The card's heading: the evening's one idea, where it is on one (§14j "A theme"). */
const pourTitle = (pour: Pour, present: PourItem[]): string => {
    const when = pour.tonight ? "Tonight" : "An evening";
    const name = namesOf(present)[0];
    const like = present.find((item) => item.likeTitle !== null)?.likeTitle;
    const pair = present.find((item) => item.pairTagName !== null)?.pairTagName;

    switch (pour.theme) {
        case "vertical":
            return name
                ? `${when}: ${name}, first to last`
                : `${when}: one performer, first to last`;
        case "drift":
            return like ? `${when}: a drift from “${short(like)}”` : `${when}: a drift`;
        case "pairing":
            return name && pair ? `${when}: ${name} and ${pair}` : `${when}: a pairing`;
        case "stranger":
            return `${when}: someone not yet named`;
        case null:
            return pour.tonight ? "Tonight’s pour" : "An earlier pour";
    }
};

/** "about 2 h 10 m" from the pour's running time. */
const runningTime = (items: PourItem[]): string | null => {
    const ms = items.reduce((sum, entry) => sum + (entry.item?.durationMs ?? 0), 0);
    const minutes = Math.round(ms / 60_000);

    if (minutes === 0) return null;

    const hours = Math.floor(minutes / 60);

    return hours > 0 ? `about ${hours} h ${minutes % 60} m` : `about ${minutes} m`;
};

/** The pour as a library view: its items, in the order poured (§14j). */
const pourView = (id: string): LibraryView => ({
    ...DEFAULT_VIEW,
    kind: "video",
    pour: id,
    sort: "pour",
});

/** "Thursday 10 December, 21:40", in the browser's own clock. */
const pouredLabel = (pouredAt: string): string => {
    const at = new Date(pouredAt);
    const day = at.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

    return `${day}, ${at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
};

/**
 * The pour, on the room (§14j): an evening's worth of videos dealt when somebody asks, in
 * sections, each a different way into the library and ticked with its lens. Until one is asked
 * for it is a single line, so it costs little to somebody who never does.
 *
 * Chosen from a round of mockups (2026-12-10, "A · On the room"), under the jumbotron and asked
 * for rather than dealt since 2026-12-11. Taste it and Screen it play it in order; Open the pour
 * shows it in the grid; Pour another deals a fresh one, and the arrows go back through the
 * earlier ones. What the evening has reached -- viewed, tasted or rated since -- fades, so the
 * strip reads as how far through you are.
 */
export const PourCard: React.FC<{ room: PourResponse }> = ({ room }) => {
    const router = useRouter();
    const queryClient = useQueryClient();
    /** The pour the arrows chose; null for this evening's latest, or the line. */
    const [shownId, setShownId] = useState<string | null>(null);
    const { data: chosen, isFetching: choosing } = useQuery({
        queryKey: queryKeys.pour.of(shownId),
        queryFn: () => api<PourResponse>(`/api/pour?id=${shownId}`),
        enabled: shownId !== null,
        placeholderData: keepPreviousData,
        staleTime: 60_000,
    });
    const pouring = useMutation({
        mutationFn: () => api<PourResponse>("/api/pour", { method: "POST" }),
        onSuccess: async (poured) => {
            // A read begun before this would otherwise land after it and put the old one back.
            await queryClient.cancelQueries({ queryKey: queryKeys.pour.all() });
            queryClient.setQueryData(queryKeys.pour.of(null), poured);
            setShownId(null);
        },
    });
    const playFromTop = usePlayFromTop();

    const pour = (shownId !== null ? chosen?.pour : null) ?? room.pour;
    const pourButton = (
        <Button
            variant="default"
            size="md"
            loading={pouring.isPending}
            onClick={() => pouring.mutate()}
        >
            {room.pour ? "Pour another" : "Pour an evening"}
        </Button>
    );
    const failed = pouring.isError && (
        <Text size="sm" c="red" role="alert">
            {pouring.error.message}
        </Text>
    );

    if (!pour) {
        const last = room.pours[0];

        return (
            <Group component="section" gap="sm" aria-label="The pour">
                {pourButton}
                {last && (
                    <Button
                        variant="subtle"
                        color="gray"
                        size="md"
                        loading={shownId !== null && choosing}
                        onClick={() => setShownId(last.id)}
                    >
                        Earlier pours
                    </Button>
                )}
                {failed}
            </Group>
        );
    }

    const at = room.pours.findIndex((stop) => stop.id === pour.id);
    const earlier = at >= 0 ? (room.pours[at + 1]?.id ?? null) : null;
    const later = at > 0 ? room.pours[at - 1].id : null;
    const goTo = (id: string | null) => {
        // What it said was about pressing it here.
        pouring.reset();
        setShownId(id === room.pour?.id ? null : id);
    };

    const present = pour.items.filter((entry) => entry.item !== null);
    const touched = present.filter((entry) => entry.touched).length;
    const time = runningTime(present);
    const view = pourView(pour.id);
    const tiles = present.flatMap((entry) => (entry.item ? [entry.item] : []));

    const taste = () => {
        forgetTastingPosition();
        openFullScreenMode(
            TASTING_PATH,
            new URLSearchParams({ kind: "video", pour: pour.id, sort: "pour" }),
            (href) => router.push(href)
        );
    };

    return (
        <Box component="section" className={classes.card} aria-labelledby="pour-title">
            <div className={classes.head}>
                <div>
                    <Group gap={4} wrap="nowrap" className={classes.days}>
                        <Button
                            variant="subtle"
                            color="gray"
                            size="compact-sm"
                            disabled={earlier === null}
                            onClick={() => goTo(earlier)}
                            aria-label="The pour before"
                        >
                            ‹
                        </Button>
                        <Text className={classes.eyebrow}>{pouredLabel(pour.pouredAt)}</Text>
                        <Button
                            variant="subtle"
                            color="gray"
                            size="compact-sm"
                            disabled={later === null}
                            onClick={() => goTo(later)}
                            aria-label="The pour after"
                        >
                            ›
                        </Button>
                    </Group>
                    <h2 id="pour-title" className={classes.title}>
                        {pourTitle(pour, present)}
                    </h2>
                    <Text size="sm" c="dimmed">
                        {[
                            `${present.length} videos`,
                            time,
                            touched > 0 ? `${touched} reached so far` : null,
                        ]
                            .filter(Boolean)
                            .join(" · ")}
                    </Text>
                </div>
                <Group gap="sm" wrap="wrap">
                    <Button color="brass" size="md" onClick={taste}>
                        Taste it
                    </Button>
                    <Button
                        variant="outline"
                        color="brass"
                        size="md"
                        onClick={() => void playFromTop(view)}
                    >
                        Screen it
                    </Button>
                    <Button
                        component={Link}
                        href={`/?pour=${pour.id}&sort=pour&view=grid`}
                        variant="subtle"
                        color="gray"
                        size="md"
                    >
                        Open the pour
                    </Button>
                    {pourButton}
                    {/* Looking back, with nothing poured this evening: back to the line. */}
                    {room.pour === null && (
                        <Button
                            variant="subtle"
                            color="gray"
                            size="md"
                            onClick={() => setShownId(null)}
                        >
                            Put it away
                        </Button>
                    )}
                </Group>
            </div>
            {failed}

            <div className={classes.strip}>
                {present.map((entry) =>
                    entry.item ? (
                        <Link
                            key={entry.mediaId}
                            href={`/media/${entry.mediaId}`}
                            className={classes.tile}
                            data-touched={entry.touched || undefined}
                            aria-label={entry.item.title}
                            onClick={() => rememberShelf(tiles)}
                        >
                            {entry.item.coverUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                    src={entry.item.coverUrl}
                                    alt=""
                                    className={classes.picture}
                                    loading="lazy"
                                />
                            ) : (
                                <span className={classes.picture} />
                            )}
                            <span
                                className={classes.tick}
                                style={{ backgroundColor: TICK[entry.reason] }}
                            />
                        </Link>
                    ) : null
                )}
            </div>

            <div className={classes.legend}>
                {/* In the order poured: the sections play as runs, so the legend reads as the
                    evening does. */}
                {[...new Set(present.map((entry) => entry.reason))].map((reason) => {
                    const items = present.filter((entry) => entry.reason === reason);

                    return items.length === 0 ? null : (
                        <span key={reason} className={classes.key}>
                            <span
                                className={classes.swatch}
                                style={{ backgroundColor: TICK[reason] }}
                            />
                            {legendLabel(reason, items)}
                        </span>
                    );
                })}
            </div>
        </Box>
    );
};
