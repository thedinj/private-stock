"use client";

import { Box, Group, Paper, Stack, Text, UnstyledButton } from "@mantine/core";

import type { FaceReviewFace, ItemFile } from "@private-stock/core";

import { FaceCropView } from "./FaceCropView";
import type { TickState } from "./faceControls";
import { LookButton } from "./LookButton";

/**
 * One person in one item, as every face surface shows them (§5f "A person in a video"): their
 * clearest face, a mark saying what is being said of them, a caption, and "Look" — the frame and
 * their other moments, and "Play it here". A press on the face changes what is said; one already
 * saved shows what it became and takes no press. Fixed in size, so nothing around it moves.
 *
 * Given the item's file, it is a row: the face, and beside it the file name whole — never cut, as
 * the performer or studio is often written there — and the folders it is in. A row is as wide as
 * the list allows, so on a phone one fills the width and the name wraps.
 */

/** The folders an item is in, as the dimmed line under its file name. */
const folderTrail = (file: ItemFile): string => file.folders.join(" › ");

/** How wide a row is at least, before the list puts two side by side. */
export const ROW_MIN = 300;

export interface CardMark {
    symbol: string;
    color: string;
    ink: string;
}

export const MARKS = {
    them: { symbol: "✓", color: "var(--mantine-color-brass-6)", ink: "var(--mantine-color-white)" },
    notThem: {
        symbol: "✕",
        color: "var(--mantine-color-dark-4)",
        ink: "var(--mantine-color-white)",
    },
    unsure: {
        symbol: "?",
        color: "var(--mantine-color-yellow-5)",
        ink: "var(--mantine-color-black)",
    },
    open: { symbol: "", color: "transparent", ink: "transparent" },
} satisfies Record<string, CardMark>;

export const PersonCardView: React.FC<{
    face: FaceReviewFace;
    others: FaceReviewFace[];
    size: number;
    mark: CardMark;
    /** How it is drawn: chosen (outlined), unsure (dashed), passed over (faded and grey). */
    look: "chosen" | "unsure" | "plain" | "faded";
    caption: string;
    label: string;
    /** What a press does; none once saved. */
    onPress?: () => void;
    /** The closer look's them / not them / unsure, where those are what is being said. */
    peekState?: { state: TickState; threeWay: boolean; onSet: (state: TickState) => void };
    onPlay: (face: FaceReviewFace) => void;
    /** The performer it may be, for "Look" to compare with. */
    compare?: { tagId: string; name: string };
    /** The item's file: given, the card is a row naming it. */
    file?: ItemFile;
    /** Something more the row says under the file, such as a name the item's text holds. */
    note?: React.ReactNode;
    /** Not dimmed for taking no press: something else on the row can be pressed. */
    lit?: boolean;
    /** A line more for the closer look, such as how alike the clearest face is alone. */
    lookNote?: string;
}> = ({
    face,
    others,
    size,
    mark,
    look,
    caption,
    label,
    onPress,
    peekState,
    onPlay,
    compare,
    file,
    note,
    lit = false,
    lookNote,
}) => {
    const picture = (
        <UnstyledButton
            disabled={!onPress}
            onClick={onPress}
            aria-label={label}
            style={{
                position: "relative",
                flex: "0 0 auto",
                borderRadius: 8,
                padding: 2,
                outline:
                    look === "chosen"
                        ? "2px solid var(--mantine-color-brass-6)"
                        : look === "unsure"
                          ? "2px dashed var(--mantine-color-yellow-6)"
                          : "2px solid transparent",
                touchAction: "manipulation",
            }}
        >
            <Box
                style={{
                    opacity: look === "faded" ? 0.3 : look === "unsure" ? 0.65 : 1,
                    filter: look === "faded" ? "grayscale(1)" : undefined,
                }}
            >
                <FaceCropView crop={face.crop} size={size} />
            </Box>
            {mark.symbol && (
                <Box
                    aria-hidden
                    style={{
                        position: "absolute",
                        right: 6,
                        top: 6,
                        width: 24,
                        height: 24,
                        borderRadius: 12,
                        display: "grid",
                        placeItems: "center",
                        fontSize: 13,
                        fontWeight: 700,
                        color: mark.ink,
                        background: mark.color,
                    }}
                >
                    {mark.symbol}
                </Box>
            )}
        </UnstyledButton>
    );
    const lookButton = (
        <LookButton
            face={face}
            others={others}
            peekState={peekState}
            onPlay={onPlay}
            compare={compare}
            note={lookNote}
        />
    );

    if (file) {
        return (
            <Paper withBorder radius="md" p={4} style={{ opacity: onPress || lit ? 1 : 0.6 }}>
                <Group gap="sm" wrap="nowrap" align="stretch">
                    {picture}
                    <Stack gap={2} style={{ flex: 1, minWidth: 0 }} py={4}>
                        <Text size="sm" fw={500} lh={1.3} style={{ overflowWrap: "anywhere" }}>
                            {file.name}
                        </Text>
                        {file.folders.length > 0 && (
                            <Text
                                size="xs"
                                c="dimmed"
                                lh={1.3}
                                style={{ overflowWrap: "anywhere" }}
                            >
                                {folderTrail(file)}
                            </Text>
                        )}
                        {note}
                        <Group gap={4} justify="space-between" wrap="nowrap" mt="auto">
                            <Text size="xs" c="dimmed" truncate>
                                {caption}
                            </Text>
                            {lookButton}
                        </Group>
                    </Stack>
                </Group>
            </Paper>
        );
    }

    return (
        <Paper withBorder radius="md" p={4} style={{ opacity: onPress ? 1 : 0.5 }}>
            <Stack gap={0} align="center">
                {picture}
                <Group gap={4} justify="space-between" w="100%" px={4} h={44} wrap="nowrap">
                    <Text size="xs" c="dimmed" truncate>
                        {caption}
                    </Text>
                    {lookButton}
                </Group>
            </Stack>
        </Paper>
    );
};
