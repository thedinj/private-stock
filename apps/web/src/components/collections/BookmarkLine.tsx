"use client";

import { useState } from "react";

import { Anchor, Button, Group, Modal, Stack, Text } from "@mantine/core";

import type { CollectionBookmark } from "@private-stock/core";

import { TOUCH_TARGET } from "@/theme";

interface BookmarkLineProps {
    bookmark: CollectionBookmark;
    /** The page on screen, zero-based. */
    page: number;
    onPage: (page: number) => void;
    onStartOver: () => void;
    touch: boolean;
}

/** When it was set, as a short date. `setAt` is SQLite's UTC `YYYY-MM-DD HH:MM:SS`. */
const setOn = (setAt: string): string =>
    new Date(`${setAt.replace(" ", "T")}Z`).toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
    });

/**
 * Where you left the list's bookmark, on its plate (§14c "A bookmark"): the place, Continue to the
 * page that holds it, and Start over to take it out — asked first, since a removed bookmark cannot
 * be got back.
 *
 * Opening the list still starts at the top; continuing is a click. Nothing is shown when the
 * list's order is no longer the one the bookmark was set under (`page` null): the bookmark is
 * kept, and returns with the order.
 */
export const BookmarkLine: React.FC<BookmarkLineProps> = ({
    bookmark,
    page,
    onPage,
    onStartOver,
    touch,
}) => {
    const [confirming, setConfirming] = useState(false);

    if (bookmark.page === null || bookmark.at === null) {
        return null;
    }

    const height = touch ? TOUCH_TARGET : undefined;
    const here = bookmark.page === page;

    return (
        <Group gap="xs" wrap="wrap" mt={4}>
            <svg width="14" height="20" viewBox="0 0 18 26" aria-hidden="true">
                <path
                    d="M1 0v24l8-5.6 8 5.6V0"
                    fill="var(--mantine-color-verdigris-5)"
                    stroke="var(--mantine-color-verdigris-7)"
                />
            </svg>
            <Text size="sm">
                Bookmarked at item {(bookmark.at + 1).toLocaleString()}
                {" · "}page {(bookmark.page + 1).toLocaleString()}
                <Text span size="sm" c="dimmed">
                    {" · "}set {setOn(bookmark.setAt)}
                </Text>
            </Text>
            {!here && (
                <Button
                    size="compact-sm"
                    h={height}
                    color="verdigris"
                    onClick={() => onPage(bookmark.page ?? 0)}
                >
                    Continue
                </Button>
            )}
            <Button
                size="compact-sm"
                h={height}
                variant="subtle"
                color="gray"
                onClick={() => setConfirming(true)}
            >
                Start over
            </Button>
            {bookmark.newSince > 0 && (
                <Text size="sm" c="brass">
                    {bookmark.newSince.toLocaleString()} new since you set it, above your bookmark.
                    {page > 0 && (
                        <>
                            {" "}
                            <Anchor
                                component="button"
                                size="sm"
                                c="brass"
                                onClick={() => onPage(0)}
                            >
                                See them
                            </Anchor>
                        </>
                    )}
                </Text>
            )}
            <Modal
                opened={confirming}
                onClose={() => setConfirming(false)}
                title="Remove your bookmark?"
                centered
            >
                <Stack gap="md">
                    <Text size="sm">
                        Your place at item {(bookmark.at + 1).toLocaleString()} is forgotten. The
                        list itself is unchanged.
                    </Text>
                    <Group justify="flex-end" gap="sm">
                        <Button variant="default" onClick={() => setConfirming(false)}>
                            Keep it
                        </Button>
                        <Button
                            color="oxblood"
                            onClick={() => {
                                setConfirming(false);
                                onStartOver();
                            }}
                        >
                            Start over
                        </Button>
                    </Group>
                </Stack>
            </Modal>
        </Group>
    );
};
