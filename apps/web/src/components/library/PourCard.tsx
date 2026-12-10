"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Box, Button, Group, Text } from "@mantine/core";

import type { PourItem, PourReason, PourResponse } from "@private-stock/core";

import { openFullScreenMode } from "@/lib/fullScreenEntry";
import { DEFAULT_VIEW, pourDayLabel, type LibraryView } from "@/lib/libraryQuery";
import { usePlayFromTop } from "@/lib/playFromTop";
import { rememberShelf } from "@/lib/returnTo";
import { TASTING_PATH } from "@/lib/showcase/set";
import { forgetTastingPosition } from "@/lib/tasting/restore";

import classes from "./PourCard.module.scss";

/**
 * Each reason's tick, from the theme's own colours (§14j). They differ in lightness as well as
 * hue, so the ticks stay apart for colour-blind eyes: gilt, oxblood, verdigris, light oak, dark oak.
 */
const TICK: Record<PourReason, string> = {
    neverOpened: "var(--mantine-color-brass-4)",
    lovedNotLately: "var(--mantine-color-oxblood-3)",
    performer: "var(--mantine-color-verdigris-4)",
    started: "var(--mantine-color-oak-3)",
    chance: "var(--mantine-color-oak-8)",
};

const REASON_ORDER: PourReason[] = [
    "neverOpened",
    "lovedNotLately",
    "performer",
    "started",
    "chance",
];

/** "a and b", "a, b and c". */
const listed = (names: string[]): string =>
    names.length <= 1
        ? (names[0] ?? "")
        : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** The legend's words for a reason, with how many of the pour it gave. */
const legendLabel = (reason: PourReason, items: PourItem[]): string => {
    const count = items.length;

    switch (reason) {
        case "neverOpened":
            return `${count} never opened`;
        case "lovedNotLately":
            return `${count} loved, not seen lately`;
        case "performer": {
            const names = [...new Set(items.flatMap((item) => item.tagName ?? []))];

            return names.length > 0 ? `${count} from ${listed(names)}` : `${count} from performers`;
        }
        case "started":
            return `${count} started, not finished`;
        case "chance":
            return `${count} at random`;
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
const pourView = (day: string): LibraryView => ({
    ...DEFAULT_VIEW,
    kind: "video",
    pour: day,
    sort: "pour",
});

/**
 * Tonight's pour, on the room (§14j): an evening's worth of videos dealt once a day from what has
 * gone unseen, each ticked with the reason it was poured.
 *
 * Chosen from a round of mockups (2026-12-10, "A · On the room"): the first thing on the room,
 * where the hero was. Taste it and Screen it play it in order; Open the pour shows it in the grid.
 * What the evening has reached -- viewed, tasted or rated since -- fades, so the strip reads as
 * how far through you are.
 */
export const PourCard: React.FC<{ pour: PourResponse }> = ({ pour }) => {
    const router = useRouter();
    const playFromTop = usePlayFromTop();
    const present = pour.items.filter((entry) => entry.item !== null);
    const touched = present.filter((entry) => entry.touched).length;
    const time = runningTime(present);
    const view = pourView(pour.day);
    const tiles = present.flatMap((entry) => (entry.item ? [entry.item] : []));

    const taste = () => {
        forgetTastingPosition();
        openFullScreenMode(
            TASTING_PATH,
            new URLSearchParams({ kind: "video", pour: pour.day, sort: "pour" }),
            (href) => router.push(href)
        );
    };

    return (
        <Box component="section" className={classes.card} aria-labelledby="pour-title">
            <div className={classes.head}>
                <div>
                    <Text className={classes.eyebrow}>{pourDayLabel(pour.day)}</Text>
                    <h1 id="pour-title" className={classes.title}>
                        Tonight’s pour
                    </h1>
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
                        href={`/?pour=${pour.day}&sort=pour&view=grid`}
                        variant="subtle"
                        color="gray"
                        size="md"
                    >
                        Open the pour
                    </Button>
                </Group>
            </div>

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
                {REASON_ORDER.map((reason) => {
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
