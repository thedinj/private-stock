"use client";

import { useState } from "react";
import { Button, Paper, Stack, Text, Title } from "@mantine/core";

import { roomKey } from "@/lib/activeDomain";

import classes from "./InsightsPage.module.scss";

/**
 * What the Insights wall and its charts share (§14i): the card, the list that unfolds, and the
 * way a figure is written and a set is opened.
 */

const SHOWN = 5;

export const number = (value: number): string => value.toLocaleString();

export const percent = (part: number, whole: number): string =>
    whole === 0 ? "—" : `${Math.round((part / whole) * 100)}%`;

export const stars = (average: number | null): string =>
    average === null ? "—" : `${average.toFixed(1)}★`;

/** The plain average of the person's ratings, from the histogram (1★ first). */
export const averageRating = (ratings: readonly number[]): number | null => {
    const rated = ratings.reduce((sum, n) => sum + n, 0);

    return rated === 0 ? null : ratings.reduce((sum, n, i) => sum + n * (i + 1), 0) / rated;
};

/**
 * A Library set of videos: what every list and backlog line counts (§14i). The Videos tab, not
 * All: All is the mixed wall with clips and stills, and has no "Tag all as" or "Tag everything
 * matching" -- the tools these sets are opened for.
 */
export const videos = (query: Record<string, string>): string =>
    `/?${new URLSearchParams({ view: "grid", kind: "video", ...query }).toString()}`;

export const Card: React.FC<{
    eyebrow?: string;
    title: string;
    rule?: string;
    className?: string;
    children: React.ReactNode;
}> = ({ eyebrow, title, rule, className, children }) => (
    <Paper className={`${classes.card} ${className ?? ""}`}>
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

/**
 * Whether a card is unfolded, remembered per card for the tab. Read as the card first renders,
 * which is after the insights have loaded on the client, so the page is drawn at its full height
 * in one go for the scroll restore to land on.
 */
export const useUnfolded = (id: string): [boolean, (open: boolean) => void] => {
    const [all, setAll] = useState(
        () => typeof window !== "undefined" && readUnfolded().includes(id)
    );

    return [
        all,
        (open) => {
            writeUnfolded(id, open);
            setAll(open);
        },
    ];
};

/** "See all n" or "Show fewer", under a list that unfolds. */
export const MoreButton: React.FC<{ all: boolean; total: number; onToggle: () => void }> = ({
    all,
    total,
    onToggle,
}) => (
    <Button
        variant="subtle"
        size="compact-sm"
        color="brass"
        className={classes.more}
        onClick={onToggle}
    >
        {all ? "Show fewer" : `See all ${number(total)}`}
    </Button>
);

/** The first few rows, and "See all" to unfold the rest in place, remembered per card. */
export const Unfolding = <T,>({
    id,
    rows,
    render,
    shown = SHOWN,
}: {
    id: string;
    rows: T[];
    render: (row: T) => React.ReactNode;
    shown?: number;
}): React.ReactElement => {
    const [all, setAll] = useUnfolded(id);

    return (
        <Stack gap={2}>
            {(all ? rows : rows.slice(0, shown)).map(render)}
            {rows.length > shown && (
                <MoreButton all={all} total={rows.length} onToggle={() => setAll(!all)} />
            )}
        </Stack>
    );
};
