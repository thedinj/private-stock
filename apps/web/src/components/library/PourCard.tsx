"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Box, Button, Group, Text } from "@mantine/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";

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

/** "21:40", in the browser's own clock: the time alone, under a heading that says the evening. */
export const pouredTime = (pouredAt: string): string =>
    new Date(pouredAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/**
 * Pours one (§14j), for the card and the Pours page alike: what comes back is this evening's
 * latest and the list of every pour kept, which is the whole of what both read.
 */
export const usePourAnother = () => {
    const queryClient = useQueryClient();

    return useMutation({
        // `first`: the evening's first, which the server answers with one poured meanwhile.
        mutationFn: (first: boolean) =>
            api<PourResponse>("/api/pour", { method: "POST", body: JSON.stringify({ first }) }),
        onSuccess: async (poured) => {
            // A read begun before this would otherwise land after it and put the old one back.
            await queryClient.cancelQueries({ queryKey: queryKeys.pour.all() });
            queryClient.setQueryData(queryKeys.pour.of(null), poured);
        },
    });
};

/**
 * How often the room's pour is read again while one is being dealt: a page that came back to a
 * deal under way (`PourResponse.pouring`) shows it landing rather than asking for another.
 */
export const POUR_DEALING_POLL_MS = 3_000;

/** For the room's pour query: read again every few seconds while one is being dealt. */
export const pollWhilePouring = (query: { state: { data?: PourResponse } }): number | false =>
    query.state.data?.pouring ? POUR_DEALING_POLL_MS : false;

/**
 * The button that deals a pour, and what it says when that fails. Spinning while this page asked
 * for one, and while one asked for elsewhere -- before leaving, in another tab -- is being dealt.
 */
export const PourButton: React.FC<{
    pouring: ReturnType<typeof usePourAnother>;
    first: boolean;
    dealing: boolean;
}> = ({ pouring, first, dealing }) => (
    <Button
        variant="default"
        size="md"
        loading={pouring.isPending || dealing}
        onClick={() => pouring.mutate(first)}
    >
        {first ? "Pour an evening" : "Pour another"}
    </Button>
);

/**
 * Forgets a pour: there to clear away test pours, so it asks once, in place -- no browser dialog
 * -- and then it is gone. What it poured is untouched; only the list of it goes.
 */
export const DeletePour: React.FC<{ id: string }> = ({ id }) => {
    const queryClient = useQueryClient();
    const [asking, setAsking] = useState(false);
    const remove = useMutation({
        mutationFn: () => api<PourResponse>(`/api/pour?id=${id}`, { method: "DELETE" }),
        onSuccess: async (room) => {
            await queryClient.cancelQueries({ queryKey: queryKeys.pour.all() });
            queryClient.removeQueries({ queryKey: queryKeys.pour.of(id) });
            queryClient.setQueryData(queryKeys.pour.of(null), room);
        },
    });

    if (!asking) {
        return (
            <Button variant="subtle" color="gray" size="md" onClick={() => setAsking(true)}>
                Delete
            </Button>
        );
    }

    return (
        <Group gap="xs">
            <Text size="sm">Delete this pour?</Text>
            <Button
                color="red"
                size="md"
                loading={remove.isPending}
                onClick={() => remove.mutate()}
            >
                Delete
            </Button>
            <Button variant="default" size="md" onClick={() => setAsking(false)}>
                Keep
            </Button>
            {remove.isError && (
                <Text size="sm" c="red" role="alert">
                    {remove.error.message}
                </Text>
            )}
        </Group>
    );
};

const PourFailed: React.FC<{ pouring: ReturnType<typeof usePourAnother> }> = ({ pouring }) =>
    pouring.isError ? (
        <Text size="sm" c="red" role="alert">
            {pouring.error.message}
        </Text>
    ) : null;

/**
 * One pour, drawn (§14j): its date and heading, the strip of the evening in sections each ticked
 * with its lens, and the legend. Taste it and Screen it play it in order; Open the pour shows it
 * in the grid. What the evening has reached -- viewed, tasted or rated since -- fades, so the
 * strip reads as how far through you are. `actions` go after those three.
 */
export const PourBody: React.FC<{
    pour: Pour;
    eyebrow: string;
    actions?: React.ReactNode;
    children?: React.ReactNode;
    /** h3 under a page's own headings, as on the Pours page. */
    heading?: "h2" | "h3";
}> = ({ pour, eyebrow, actions, children, heading: Heading = "h2" }) => {
    const router = useRouter();
    const playFromTop = usePlayFromTop();

    const present = pour.items.filter((entry) => entry.item !== null);
    const touched = present.filter((entry) => entry.touched).length;
    const time = runningTime(present);
    const view = pourView(pour.id);
    const tiles = present.flatMap((entry) => (entry.item ? [entry.item] : []));
    const titleId = `pour-title-${pour.id}`;

    const taste = () => {
        forgetTastingPosition();
        openFullScreenMode(
            TASTING_PATH,
            new URLSearchParams({ kind: "video", pour: pour.id, sort: "pour" }),
            (href) => router.push(href)
        );
    };

    return (
        <Box component="section" className={classes.card} aria-labelledby={titleId}>
            <div className={classes.head}>
                <div>
                    <Text className={classes.eyebrow}>{eyebrow}</Text>
                    <Heading id={titleId} className={classes.title}>
                        {pourTitle(pour, present)}
                    </Heading>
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
                    {actions}
                </Group>
            </div>
            {children}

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

/**
 * The pour, on the room (§14j): this evening's latest, dealt when somebody asks. Until one is
 * asked for it is a single line, so it costs little to somebody who never does.
 *
 * Chosen from a round of mockups (2026-12-10, "A · On the room"), under the jumbotron and asked
 * for rather than dealt since 2026-12-11. The room holds one pour only since 2026-12-15: the
 * arrows that stepped back through the earlier ones gave way to the Pours page, which has them
 * all, and the card links to it.
 */
export const PourCard: React.FC<{ room: PourResponse }> = ({ room }) => {
    const pouring = usePourAnother();
    const pour = room.pour;
    const allPours = room.pours.length > 0 && (
        <Button component={Link} href="/pours" variant="subtle" color="gray" size="md">
            {pour ? "All pours" : "Earlier pours"}
        </Button>
    );

    if (!pour) {
        return (
            <Group component="section" gap="sm" aria-label="The pour">
                <PourButton pouring={pouring} first dealing={room.pouring} />
                {allPours}
                <PourFailed pouring={pouring} />
            </Group>
        );
    }

    return (
        <PourBody
            pour={pour}
            eyebrow={pouredLabel(pour.pouredAt)}
            actions={
                <>
                    <PourButton pouring={pouring} first={false} dealing={room.pouring} />
                    {allPours}
                    <DeletePour id={pour.id} />
                </>
            }
        >
            <PourFailed pouring={pouring} />
        </PourBody>
    );
};
