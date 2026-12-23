"use client";

import { SegmentedControl, Stack, Text } from "@mantine/core";

import { DWELL_CHOICES, snapDwellSeconds, type DwellSeconds } from "@/lib/stageDwell";

/**
 * How long a show holds each picture (§14b): in the Playback menu, and in the bar of the picture
 * being held. Four values rather than a number field: one tap, and no representable value that
 * could turn the show into a stroboscope.
 */
export const DwellChoice: React.FC<{
    value: DwellSeconds;
    onChange: (seconds: DwellSeconds) => void;
    disabled?: boolean;
}> = ({ value, onChange, disabled }) => (
    <Stack gap={4}>
        <Text size="sm">Hold each picture</Text>
        <SegmentedControl
            color="brass"
            fullWidth
            disabled={disabled}
            value={String(value)}
            onChange={(seconds) => onChange(snapDwellSeconds(seconds))}
            data={DWELL_CHOICES.map((seconds) => ({
                value: String(seconds),
                label: `${seconds}s`,
            }))}
        />
    </Stack>
);
