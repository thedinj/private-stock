"use client";

import Link from "next/link";
import { Affix, Anchor, Box, Paper, Stack, Text } from "@mantine/core";

import {
    matchStrength,
    trackRecord,
    type MatchStrength,
    type MediaKind,
    type NameClueSource,
    type RunnerUpGap,
} from "@private-stock/core";

import classes from "@/components/review/Review.module.scss";
import { HoldBottomBar } from "@/components/shell/HoldBottomBar";
import { ROW_MIN } from "./PersonCardView";

/**
 * What the face reviews that say who people are share (§5f): Suggestions, New people and Who is
 * this? ask different questions of the same cards, and lay them out, save them and say what was
 * saved the same way.
 */

/** Cards as rows naming their files: one a line on a phone, side by side where there is room. */
export const CardRows: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <Box
        style={{
            display: "grid",
            gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${ROW_MIN}px), 1fr))`,
            gap: 8,
        }}
    >
        {children}
    </Box>
);

/**
 * Above the page, below anything opened over it: Mantine's dialogs, sheets and popovers sit at 200
 * and up, and a bar at 200 drawn after them covered the foot of Full frame, where a watermark is.
 */
export const SAVE_BAR_LAYER = 150;

/**
 * The bar a review is saved from, held at the bottom of the screen so its button is always in
 * reach — on a phone the cards run far below the fold. The page under it leaves room for it
 * (`SAVE_BAR_ROOM`).
 */
export const SaveBar: React.FC<{ failure?: string | null; children: React.ReactNode }> = ({
    failure,
    children,
}) => (
    <Affix position={{ bottom: 12, left: 12, right: 12 }} zIndex={SAVE_BAR_LAYER}>
        <HoldBottomBar />
        <Paper
            withBorder
            shadow="md"
            radius="md"
            p="sm"
            maw={720}
            mx="auto"
            className={classes.breakNames}
        >
            <Stack gap={6}>
                {failure && (
                    <Text size="xs" c="oxblood.4">
                        {failure}
                    </Text>
                )}
                {children}
            </Stack>
        </Paper>
    </Affix>
);

/** How much room a page leaves at its foot for the save bar, so the last cards are not under it. */
export const SAVE_BAR_ROOM = 160;

/** The performer something was saved as, linked to their page: where to go on with them. */
export const PerformerLink: React.FC<{ tagId: string; name: string }> = ({ tagId, name }) => (
    <Anchor component={Link} href={`/tags/${tagId}`} prefetch={false} size="sm" fw={600}>
        {name} ›
    </Anchor>
);

/** How an item names a performer, in a card's words (§5f "Names on their items"). */
export const SOURCE_WORD: Record<NameClueSource, string> = {
    tagged: "tagged",
    screen: "on screen",
    filename: "file name",
    title: "title",
    metadata: "metadata",
};

/** How alike a face found by a search is, in words (§5f "Who is this?"). */
export const STRENGTH_LABEL: Record<MatchStrength, string> = {
    strong: "Very alike",
    likely: "Alike",
    possible: "Somewhat alike",
    weak: "Faintly alike",
};

/**
 * How often matches like this one were right, in words (§5f "How sure"): a count in a hundred
 * where the measurement had a hundred cases to say it with, a rough one in ten where it did not,
 * and never "all", which no measurement shows.
 */
export const trackRecordWords = (kind: MediaKind, score: number, second: number | null): string => {
    const { right, of } = trackRecord(kind, score, second);
    const rate = right / of;

    if (rate < 0.2) return "Matches like this were rarely right";

    return of >= 100
        ? `Matches like this were right ${Math.min(99, Math.round(rate * 100))} times in 100`
        : `Matches like this were right about ${Math.min(9, Math.round(rate * 10))} in 10`;
};

/** How the runner-up compares with the match, in words (§5f "How sure"). */
export const RUNNER_UP_WORD: Record<RunnerUpGap, string> = {
    far: "far less alike",
    less: "less alike",
    near: "nearly as alike",
};

/** What the closer look says of the clearest face alone, beside the person as a whole. */
export const clearestFaceWords = (bestFaceScore: number | null): string | undefined =>
    bestFaceScore === null
        ? undefined
        : `Clearest face alone: ${STRENGTH_LABEL[matchStrength(bestFaceScore)].toLowerCase()}`;
