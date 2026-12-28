"use client";

import { ActionIcon, Button } from "@mantine/core";

import { ViewerKeyTip } from "@/components/KeyTip";
import { LeapBackGlyph, LeapGlyph, LookAlikeGlyph } from "@/components/media/Glyph";
import type { ViewerAction } from "@/lib/viewerKeys";
import { TOUCH_TARGET } from "@/theme";

/** One of them: a labelled button, or on a phone its glyph alone. */
const Control: React.FC<{
    action: ViewerAction;
    label: string;
    /** What it does, a little more fully. */
    tip: string;
    glyph: (size: number) => React.ReactNode;
    narrow: boolean;
    /** On the button in place of the label. */
    text?: string;
    active?: boolean;
    busy?: boolean;
    onClick: () => void;
}> = ({ action, label, tip, glyph, narrow, text, active, busy, onClick }) => (
    <ViewerKeyTip action={action} label={tip}>
        {narrow && text === undefined ? (
            <ActionIcon
                variant={active ? "light" : "subtle"}
                color={active ? "brass" : "gray"}
                size={TOUCH_TARGET}
                aria-label={label}
                aria-pressed={active}
                loading={busy}
                onClick={onClick}
            >
                {glyph(20)}
            </ActionIcon>
        ) : (
            <Button
                variant={active ? "light" : narrow ? "subtle" : "default"}
                color={active ? "brass" : "gray"}
                h={narrow ? TOUCH_TARGET : undefined}
                px={narrow ? "xs" : undefined}
                leftSection={glyph(narrow ? 20 : 16)}
                aria-label={text === undefined ? undefined : label}
                aria-pressed={active}
                loading={busy}
                onClick={onClick}
            >
                {text ?? label}
            </Button>
        )}
    </ViewerKeyTip>
);

/**
 * Find, Leap and the way back from one, on the row under the picture (§5e "Find and leap"). Back
 * is there only once there is somewhere to go back to, with how many leaps that is.
 */
export const FindControls: React.FC<{
    narrow: boolean;
    find: { open: boolean; toggle: () => void } | null;
    leap: { busy: boolean; onLeap: () => void } | null;
    back: { count: number; onBack: () => void };
}> = ({ narrow, find, leap, back }) => (
    <>
        {find && (
            <Control
                action="find"
                label="Find"
                tip="Everything that matches this frame"
                glyph={(size) => <LookAlikeGlyph size={size} />}
                narrow={narrow}
                active={find.open}
                onClick={find.toggle}
            />
        )}
        {leap && (
            <Control
                action="leap"
                label="Leap"
                tip="To the closest frame in another item. Again within a few seconds for a different one"
                glyph={(size) => <LeapGlyph size={size} />}
                narrow={narrow}
                busy={leap.busy}
                onClick={leap.onLeap}
            />
        )}
        {back.count > 0 && (
            <Control
                action="leapBack"
                label={`Back a leap, ${back.count} to go back`}
                tip="Back a leap"
                glyph={(size) => <LeapBackGlyph size={size} />}
                narrow={narrow}
                text={String(back.count)}
                onClick={back.onBack}
            />
        )}
    </>
);
