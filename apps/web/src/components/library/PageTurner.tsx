"use client";

import { useState } from "react";
import { Button, Center, Group, Stack, Text, TextInput } from "@mantine/core";

/** Long enough for any library, short enough that the row offset stays a safe integer. */
const MAX_DIGITS = 6;

interface PageTurnerProps {
    /** Zero-based, as the address is. The field counts from one. */
    page: number;
    hasMore: boolean;
    onPage: (page: number) => void;
}

/**
 * The library's pager: Previous, the page number, Next.
 *
 * The number is a field, for somebody who knows which page they want. Nothing counts the pages
 * (§20 "Counts nobody acts on"), so it takes any number and `PastTheEnd` answers one too high.
 * Go is a button as well as Enter because a phone's number pad may have no Enter, and leaving the
 * field does nothing because leaving it is how Next gets pressed.
 */
export const PageTurner: React.FC<PageTurnerProps> = ({ page, hasMore, onPage }) => {
    /** What is typed and not yet gone to; null shows the page. */
    const [draft, setDraft] = useState<string | null>(null);

    const turn = (next: number) => {
        setDraft(null);
        onPage(next);
    };

    const wanted = Number(draft ?? "");

    return (
        <Center py="lg">
            <form
                onSubmit={(event) => {
                    event.preventDefault();

                    if (wanted >= 1 && wanted !== page + 1) turn(wanted - 1);
                    else setDraft(null);
                }}
            >
                <Group gap="sm" justify="center">
                    <Button variant="default" disabled={page === 0} onClick={() => turn(page - 1)}>
                        Previous
                    </Button>
                    <Group gap={6} wrap="nowrap">
                        <Text size="sm" c="dimmed">
                            Page
                        </Text>
                        <TextInput
                            aria-label="Page number"
                            w={72}
                            inputMode="numeric"
                            enterKeyHint="go"
                            autoComplete="off"
                            maxLength={MAX_DIGITS}
                            styles={{ input: { textAlign: "center" } }}
                            value={draft ?? String(page + 1)}
                            onChange={(event) =>
                                setDraft(event.currentTarget.value.replace(/\D/g, ""))
                            }
                            onFocus={(event) => event.currentTarget.select()}
                            onBlur={() => {
                                if (draft === "") setDraft(null);
                            }}
                            onKeyDown={(event) => {
                                if (event.key === "Escape") setDraft(null);
                            }}
                        />
                        {wanted >= 1 && wanted !== page + 1 && (
                            <Button type="submit" color="brass" px="sm">
                                Go
                            </Button>
                        )}
                    </Group>
                    <Button variant="default" disabled={!hasMore} onClick={() => turn(page + 1)}>
                        Next
                    </Button>
                </Group>
            </form>
        </Center>
    );
};

interface PastTheEndProps {
    page: number;
    /** The page the jump was made from, zero-based. */
    back: number;
    onPage: (page: number) => void;
}

/** A page number past the last one: says so, and goes back to where it was typed. */
export const PastTheEnd: React.FC<PastTheEndProps> = ({ page, back, onPage }) => (
    <Stack align="center" gap="sm" py={60}>
        <Text fw={600}>There is no page {(page + 1).toLocaleString()}</Text>
        <Button variant="default" onClick={() => onPage(back)}>
            Back to page {(back + 1).toLocaleString()}
        </Button>
    </Stack>
);
