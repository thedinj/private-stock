"use client";

import { Button, Popover, Stack, Switch } from "@mantine/core";

import { SlidersGlyph } from "@/components/media/Glyph";

/**
 * How a page behaves when you arrive and when the thing playing ends (§14b): the item page's and
 * the clip page's one menu, so the two say the same things in the same words.
 *
 * Each switch is a device preference (`usePlaybackPref`), passed in rather than read here: the
 * clip page lets Play from the top roll on whatever the stored switch says, so the value shown is
 * the page's, and the setter writes both.
 *
 * Not a settings page, for the reason these never were: each belongs to this device rather than
 * the account, and burying them would make them harder to turn off than they were to turn on.
 */

interface PlaybackMenuProps {
    /** Icon only, on a narrow screen. */
    narrow: boolean;
    /** "Play videos on open", where arriving can mean anything but playing. */
    playOnOpen?: { checked: boolean; onChange: (on: boolean) => void };
    autoplayNext: { checked: boolean; onChange: (on: boolean) => void; description: string };
    repeat: { checked: boolean; onChange: (on: boolean) => void; description: string };
    /** Anything only this page has, under the switches. */
    children?: React.ReactNode;
}

export const PlaybackMenu: React.FC<PlaybackMenuProps> = ({
    narrow,
    playOnOpen,
    autoplayNext,
    repeat,
    children,
}) => (
    <Popover position="bottom-end" withinPortal shadow="md" width={280}>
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
                <Switch
                    color="brass"
                    label="Autoplay next"
                    description={autoplayNext.description}
                    checked={autoplayNext.checked}
                    onChange={(event) => autoplayNext.onChange(event.currentTarget.checked)}
                />
                {/* Wins over Autoplay next: both on is "this one again", which is what someone
                    turning Repeat on is asking for. */}
                <Switch
                    color="brass"
                    label="Repeat"
                    description={repeat.description}
                    checked={repeat.checked}
                    onChange={(event) => repeat.onChange(event.currentTarget.checked)}
                />
                {children}
            </Stack>
        </Popover.Dropdown>
    </Popover>
);
