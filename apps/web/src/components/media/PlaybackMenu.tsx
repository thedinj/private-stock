"use client";

import { Button, Popover, SegmentedControl, Stack, Switch, Text } from "@mantine/core";

import { SlidersGlyph } from "@/components/media/Glyph";
import type { AtEnd } from "@/lib/playbackPrefs";
import { MENU_POPOVER } from "@/theme";

/**
 * How a page behaves when you arrive and when the thing playing ends (§14b): the item page's and
 * the clip page's one menu, so the two say the same things in the same words.
 *
 * Each is a device preference (`usePlaybackPref`, `useAtEnd`), passed in rather than read here:
 * the clip page lets Play from the top roll on whatever is stored, so the value shown is the
 * page's, and the setter writes both.
 *
 * Not a settings page, for the reason these never were: each belongs to this device rather than
 * the account, and burying them would make them harder to turn off than they were to turn on.
 */

interface PlaybackMenuProps {
    /** Icon only, on a narrow screen. */
    narrow: boolean;
    /** "Play videos on open", where arriving can mean anything but playing. */
    playOnOpen?: { checked: boolean; onChange: (on: boolean) => void };
    /** Stop, play the next, or repeat (`useAtEnd`); `description` says what each means here. */
    atEnd: { value: AtEnd; onChange: (value: AtEnd) => void; description: string };
    /** Anything only this page has, under the switches. */
    children?: React.ReactNode;
}

export const PlaybackMenu: React.FC<PlaybackMenuProps> = ({
    narrow,
    playOnOpen,
    atEnd,
    children,
}) => (
    <Popover {...MENU_POPOVER} position="bottom-end" width={280}>
        <Popover.Target>
            <Button
                size={narrow ? "sm" : "compact-sm"}
                variant="subtle"
                color="gray"
                leftSection={<SlidersGlyph />}
                aria-label="Playback settings"
                title="Playback settings"
            >
                {narrow ? null : "Playback"}
            </Button>
        </Popover.Target>
        <Popover.Dropdown>
            <Stack gap="md">
                {playOnOpen && (
                    <Switch
                        color="brass"
                        label="Play videos on open"
                        checked={playOnOpen.checked}
                        onChange={(event) => playOnOpen.onChange(event.currentTarget.checked)}
                    />
                )}
                {/* One choice of three: two switches could both be on, and then one of them
                    did nothing. */}
                <Stack gap={4}>
                    <Text size="sm">When it ends</Text>
                    <SegmentedControl
                        color="brass"
                        fullWidth
                        value={atEnd.value}
                        onChange={(value) => atEnd.onChange(value as AtEnd)}
                        data={[
                            { value: "stop", label: "Stop" },
                            { value: "next", label: "Play next" },
                            { value: "repeat", label: "Repeat" },
                        ]}
                    />
                    <Text size="xs" c="dimmed">
                        {atEnd.description}
                    </Text>
                </Stack>
                {children}
            </Stack>
        </Popover.Dropdown>
    </Popover>
);
