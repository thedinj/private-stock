"use client";

import { useState } from "react";
import { Menu, Popover, Text } from "@mantine/core";
import { useElementSize, useMediaQuery } from "@mantine/hooks";

import {
    CheckGlyph,
    CloseGlyph,
    FullscreenGlyph,
    MoreGlyph,
    MutedGlyph,
    NextGlyph,
    PauseGlyph,
    PlayGlyph,
    PreviousGlyph,
    ReplayGlyph,
    SoundGlyph,
    TimerGlyph,
} from "@/components/media/Glyph";
import { SkipButton } from "@/components/SkipButton";
import { SpeedButton } from "@/components/SpeedButton";
import { SPEEDS } from "@/lib/playbackRate";
import { SKIP_CHOICES, type SkipSeconds } from "@/lib/skipLengths";
import type { ViewerAction } from "@/lib/viewerKeys";
import { MENU_POPOVER, TOUCH_TARGET } from "@/theme";

import { StageBar } from "./StageBar";
import { StageButton } from "./StageButton";
import { StageCaption, type StageCaptionContent } from "./StageCaption";
import { StageCorner } from "./StageCorner";

import classes from "./Stage.module.scss";

/**
 * The controls of everything that plays (§14b "One player"): a film, a photograph, a clip, a reel,
 * a taste, an enlarged still, and a film on a TV. **The only bar there is** -- a player says what
 * it can do and this draws it, so a button is in one place, looks one way and names one key
 * wherever it appears. A test fails if a player builds its own (`playersShare.test.ts`).
 *
 * The order never changes: the way through the set at the two ends of the transport, the jumps
 * inside them, play in the middle; then the judging, on a full screen; then what this stage adds,
 * speed, sound, full screen and "more". Whatever a stage leaves out is absent, not greyed --
 * except in the tasting, whose set changes kind under the thumb and says `disabled` instead.
 *
 * On a phone the row is the transport, and the rest is in "more".
 */

/** Something a stage adds to the bar: a button on a wide screen, a line of "more" on a phone. */
export interface StageControl {
    id: string;
    label: string;
    glyph: React.ReactNode;
    onClick: () => void;
    /** Whose key its tooltip names. */
    action?: ViewerAction;
    active?: boolean;
    disabled?: boolean;
    busy?: boolean;
    tone?: "brass" | "gray" | "oxblood";
    /** Said under it in the menu, where there is no tooltip to say it: why it is off. */
    why?: string | null;
    /** Kept out of "more" on a phone: on the row, or at the end of the scrubber's line. */
    onPhone?: "row" | "line";
    /** Its glyph is a word or a figure, which a square would cut. */
    wide?: boolean;
    warms?: string | null;
}

export interface StageSteps {
    previous: (() => void) | null;
    next: (() => void) | null;
}

interface StageControlsProps {
    /** Laid over a picture that has the whole screen, and gone while `hidden`. */
    overlay: boolean;
    hidden: boolean;
    /** A pointer resting on any of it, which holds it up. A finger that tapped is not one. */
    onHover?: (on: boolean) => void;
    /** A menu or a strip of choices open, which holds it up too. */
    onChoosing?: (open: boolean) => void;
    /** Clicks on the controls stay off the picture they are laid over. */
    contained?: boolean;
    barRef?: React.Ref<HTMLDivElement>;
    captionRef?: React.Ref<HTMLDivElement>;
    barClassName?: string;
    /** The TV's remote (§11): larger, the transport in a row of its own. */
    docked?: boolean;

    /** What is on show, across the top. */
    caption?: StageCaptionContent | null;
    /** The ways out, top right of an overlay, before full screen and close. */
    corner?: readonly StageControl[];
    fullscreen: { on: boolean; toggle: () => void } | null;
    close?: { label: string; onClose: () => void } | null;

    /** Over everything else in the bar. */
    above?: React.ReactNode;
    /** The scrubber, and the clock that goes with it. */
    line?: { scrubber: React.ReactNode; positionMs: number; durationMs: number } | null;
    steps?: StageSteps | null;
    /** A set of items unless this says otherwise: clips, frames. */
    stepsName?: string;
    /** Null where nothing plays: a photograph with no show running. */
    play: {
        state: "playing" | "paused" | "ended";
        toggle: () => void;
        disabled?: boolean;
        labels?: { play: string; pause: string };
    } | null;
    jump?: {
        backSeconds: SkipSeconds;
        forwardSeconds: SkipSeconds;
        onBackSeconds: (seconds: SkipSeconds) => void;
        onForwardSeconds: (seconds: SkipSeconds) => void;
        seekBy: (ms: number) => void;
        disabled?: boolean;
    } | null;
    /** Between the transport and the rest: the line that counts a photograph's hold. */
    middle?: React.ReactNode;
    judge?: React.ReactNode;
    suggestion?: React.ReactNode;
    extras?: readonly StageControl[];
    speed?: { rate: number; onRate: (rate: number) => void; disabled?: boolean } | null;
    sound?: { muted: boolean; toggle: () => void } | null;
    /** A few choices behind one button; under the actions in "more" on a phone. */
    settings?: { label: string; glyph: React.ReactNode; panel: React.ReactNode } | null;
    /** The page's own actions, as `Menu.Item`s. */
    menuItems?: React.ReactNode;
}

const formatTime = (ms: number): string => {
    const total = Math.max(0, Math.round(ms / 1000));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;

    return hours > 0
        ? `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
        : `${minutes}:${String(seconds).padStart(2, "0")}`;
};

const DOCKED_STEP = 48;
const DOCKED_PLAY = 56;
/** Under a mouse, in the page. */
const POINTER_SIZE = 34;
/** What the clock and the glasses take of a row, at their longest. */
const CLOCK_ROOM = 120;
const JUDGE_ROOM = 280;

export const StageControls: React.FC<StageControlsProps> = ({
    overlay,
    hidden,
    onHover,
    onChoosing,
    contained = false,
    barRef,
    captionRef,
    barClassName,
    docked = false,
    caption = null,
    corner = [],
    fullscreen,
    close = null,
    above,
    line = null,
    steps = null,
    stepsName = "item",
    play,
    jump = null,
    middle,
    judge,
    suggestion,
    extras = [],
    speed = null,
    sound = null,
    settings = null,
    menuItems,
}) => {
    /** Upright, a phone gives the glasses a row of their own; on its side it has no height to. */
    const narrow = useMediaQuery("(max-width: 36em)") ?? false;
    const coarse = useMediaQuery("(pointer: coarse)") ?? false;
    /** Which page of "more" is showing: its actions, or the speeds. */
    const [view, setView] = useState<"actions" | "speed">("actions");

    const size = coarse || overlay ? TOUCH_TARGET : POINTER_SIZE;

    /**
     * A phone, where seven targets of 44px are what fits across -- or a bar with a phone's room:
     * a tablet's page beside the sidebar, a drawer. Measured, because the screen does not say how
     * much of it the player has, and a row that is too long loses full screen and "more" first.
     */
    const phone = useMediaQuery("(max-width: 48em)") ?? false;
    const { ref: rowRef, width: rowWidth } = useElementSize<HTMLDivElement>();
    const rowNeeds =
        (size + 10) *
            ((steps ? 2 : 0) +
                (jump ? 2 : 0) +
                (play ? 1 : 0) +
                extras.length +
                (speed ? 1 : 0) +
                (sound ? 1 : 0) +
                (settings ? 1 : 0) +
                (fullscreen && !overlay ? 1 : 0) +
                (menuItems ? 1 : 0)) +
        (line ? CLOCK_ROOM : 0) +
        (overlay && judge ? JUDGE_ROOM : 0);
    const compact = phone || (!docked && rowWidth > 0 && rowWidth < rowNeeds);
    const stepSize = docked ? DOCKED_STEP : size;
    const stepGlyph = docked ? 24 : undefined;

    const hover = {
        onPointerEnter: (event: React.PointerEvent) => onHover?.(event.pointerType !== "touch"),
        onPointerLeave: () => onHover?.(false),
        ...(contained && {
            onClick: (event: React.MouseEvent) => event.stopPropagation(),
            onPointerDown: (event: React.PointerEvent) => event.stopPropagation(),
        }),
    };

    const button = ({ id, glyph, why: _why, onPhone: _onPhone, ...control }: StageControl) => (
        <StageButton key={id} size={size} {...control}>
            {glyph}
        </StageButton>
    );

    // The TV's remote keeps its clock with the transport, so the line is the scrubber alone.
    const phoneLine = compact && !docked;
    const onLine = phoneLine ? extras.filter((extra) => extra.onPhone === "line") : [];
    const onRow = compact ? extras.filter((extra) => extra.onPhone === "row") : extras;
    const inMenu = compact ? extras.filter((extra) => extra.onPhone === undefined) : [];

    const muteLabel = sound?.muted ? "Unmute" : "Mute";
    const speedInMenu = compact && speed !== null && !speed.disabled;
    const phoneActions = inMenu.length > 0 || speedInMenu || (compact && sound !== null);
    const more = phoneActions || Boolean(menuItems) || (compact && settings !== null);

    const playLabel =
        play?.state === "ended"
            ? "Play again"
            : play?.state === "playing"
              ? (play.labels?.pause ?? "Pause")
              : (play?.labels?.play ?? "Play");
    const playGlyph = docked ? 28 : undefined;

    return (
        <>
            {caption && overlay && !docked && (
                <StageCaption
                    {...caption}
                    ref={captionRef}
                    hidden={hidden}
                    cornerButtons={corner.length + (fullscreen ? 1 : 0) + (close ? 1 : 0)}
                />
            )}

            {overlay && !docked && (
                <StageCorner hidden={hidden} {...hover}>
                    {corner.map((control) => button(control))}
                    {fullscreen && (
                        <StageButton
                            action="fullscreen"
                            label={fullscreen.on ? "Leave full screen" : "Full screen"}
                            onClick={fullscreen.toggle}
                        >
                            <FullscreenGlyph />
                        </StageButton>
                    )}
                    {close && (
                        <StageButton action="close" label={close.label} onClick={close.onClose}>
                            <CloseGlyph />
                        </StageButton>
                    )}
                </StageCorner>
            )}

            <StageBar
                ref={barRef}
                overlay={overlay}
                hidden={hidden}
                className={barClassName}
                {...hover}
            >
                {above}
                {overlay && !docked && suggestion}
                {overlay && !docked && narrow && judge && (
                    <div className={classes.judgeRow}>{judge}</div>
                )}

                {line &&
                    (phoneLine ? (
                        <div className={classes.line}>
                            <Text size="xs" c="dimmed" className={classes.time}>
                                {formatTime(line.positionMs)}
                            </Text>
                            <div className={classes.scrubber}>{line.scrubber}</div>
                            <Text size="xs" c="dimmed" className={classes.time}>
                                {formatTime(line.durationMs)}
                            </Text>
                            {onLine.map(button)}
                        </div>
                    ) : (
                        line.scrubber
                    ))}

                <div
                    ref={rowRef}
                    className={docked ? `${classes.row} ${classes.docked}` : classes.row}
                >
                    {docked && line && (
                        <Text className={classes.dockClock} aria-live="off">
                            {formatTime(line.positionMs)}
                            {line.durationMs > 0 && (
                                <Text span c="dimmed" inherit className={classes.dockTotal}>
                                    {" / "}
                                    {formatTime(line.durationMs)}
                                </Text>
                            )}
                        </Text>
                    )}

                    <div className={classes.transport}>
                        {steps && (
                            <StageButton
                                action="previous"
                                label={`Previous ${stepsName}`}
                                size={stepSize}
                                grounded={docked}
                                disabled={!steps.previous}
                                onClick={() => steps.previous?.()}
                            >
                                <PreviousGlyph size={stepGlyph} />
                            </StageButton>
                        )}
                        {jump && (
                            <SkipButton
                                direction="back"
                                seconds={jump.backSeconds}
                                choices={SKIP_CHOICES}
                                onChoose={jump.onBackSeconds}
                                hotkey="j"
                                size={stepSize}
                                coarse={coarse}
                                className={docked ? classes.grounded : classes.button}
                                glyphSize={stepGlyph}
                                disabled={jump.disabled}
                                onSkip={() => jump.seekBy(-jump.backSeconds * 1_000)}
                            />
                        )}
                        {/* Between the two jumps, so the button that leaves the item is never the
                            one beside it. */}
                        {play && (
                            <StageButton
                                action="play"
                                label={playLabel}
                                size={docked ? DOCKED_PLAY : size}
                                prominent={docked}
                                disabled={play.disabled}
                                onClick={play.toggle}
                            >
                                {play.state === "ended" ? (
                                    <ReplayGlyph size={playGlyph} />
                                ) : play.state === "playing" ? (
                                    <PauseGlyph size={playGlyph} />
                                ) : (
                                    <PlayGlyph size={playGlyph} />
                                )}
                            </StageButton>
                        )}
                        {jump && (
                            <SkipButton
                                direction="forward"
                                seconds={jump.forwardSeconds}
                                choices={SKIP_CHOICES}
                                onChoose={jump.onForwardSeconds}
                                hotkey="l"
                                size={stepSize}
                                coarse={coarse}
                                className={docked ? classes.grounded : classes.button}
                                glyphSize={stepGlyph}
                                disabled={jump.disabled}
                                onSkip={() => jump.seekBy(jump.forwardSeconds * 1_000)}
                            />
                        )}
                        {steps && (
                            <StageButton
                                action="next"
                                label={`Next ${stepsName}`}
                                size={stepSize}
                                grounded={docked}
                                disabled={!steps.next}
                                onClick={() => steps.next?.()}
                            >
                                <NextGlyph size={stepGlyph} />
                            </StageButton>
                        )}
                    </div>

                    {line && !compact && !docked && (
                        <Text size="xs" c="dimmed" className={classes.time}>
                            {formatTime(line.positionMs)} / {formatTime(line.durationMs)}
                        </Text>
                    )}

                    {middle}
                    {!docked && !middle && <div className={classes.spring} />}
                    {overlay && !docked && !narrow && judge && (
                        <>
                            {judge}
                            {!middle && <div className={classes.spring} />}
                        </>
                    )}

                    {onRow.map(button)}

                    {!compact && speed && (
                        <SpeedButton
                            rate={speed.rate}
                            onRate={speed.onRate}
                            coarse={coarse}
                            h={size}
                            miw={size}
                            className={classes.button}
                            disabled={speed.disabled}
                            onChoosingChange={onChoosing}
                        />
                    )}
                    {!compact && sound && (
                        <StageButton
                            action="mute"
                            label={muteLabel}
                            size={size}
                            onClick={sound.toggle}
                        >
                            {sound.muted ? <MutedGlyph /> : <SoundGlyph />}
                        </StageButton>
                    )}
                    {!compact && settings && (
                        <Popover {...MENU_POPOVER} position="top-end" onChange={onChoosing}>
                            <Popover.Target>
                                <button
                                    type="button"
                                    className={classes.settings}
                                    style={{ minWidth: size, height: size }}
                                    aria-label={settings.label}
                                    title={settings.label}
                                >
                                    {settings.glyph}
                                </button>
                            </Popover.Target>
                            <Popover.Dropdown>{settings.panel}</Popover.Dropdown>
                        </Popover>
                    )}

                    {/* In the page, and on the remote; over a picture it is in the corner. */}
                    {fullscreen && (!overlay || docked) && (
                        <StageButton
                            action="fullscreen"
                            label={fullscreen.on ? "Leave full screen" : "Full screen"}
                            size={size}
                            onClick={fullscreen.toggle}
                        >
                            <FullscreenGlyph />
                        </StageButton>
                    )}

                    {more && (
                        <Menu
                            position="top-end"
                            withinPortal
                            classNames={{ item: classes.menuItem }}
                            onChange={onChoosing}
                            onClose={() => setView("actions")}
                        >
                            <Menu.Target>
                                <button
                                    type="button"
                                    className={classes.settings}
                                    style={{ minWidth: size, height: size }}
                                    aria-label="More"
                                    title="More"
                                >
                                    <MoreGlyph />
                                </button>
                            </Menu.Target>
                            <Menu.Dropdown maw="calc(100vw - 16px)">
                                {view === "speed" && speed ? (
                                    <>
                                        <Menu.Item
                                            closeMenuOnClick={false}
                                            onClick={() => setView("actions")}
                                        >
                                            ‹ Speed
                                        </Menu.Item>
                                        <Menu.Divider />
                                        {SPEEDS.map((rate) => (
                                            <Menu.Item
                                                key={rate}
                                                onClick={() => speed.onRate(rate)}
                                                data-here={rate === speed.rate || undefined}
                                                leftSection={
                                                    rate === speed.rate ? (
                                                        <CheckGlyph size={16} />
                                                    ) : (
                                                        <></>
                                                    )
                                                }
                                            >
                                                {rate}×
                                            </Menu.Item>
                                        ))}
                                    </>
                                ) : (
                                    <>
                                        {inMenu.map((extra) => (
                                            <Menu.Item
                                                key={extra.id}
                                                leftSection={extra.glyph}
                                                disabled={extra.disabled || extra.busy}
                                                onClick={extra.onClick}
                                            >
                                                {extra.label}
                                                {extra.why && (
                                                    <Text size="xs" c="dimmed">
                                                        {extra.why}
                                                    </Text>
                                                )}
                                            </Menu.Item>
                                        ))}
                                        {/* A second page rather than a submenu: nothing opens
                                            sideways off a narrow screen. */}
                                        {speedInMenu && (
                                            <Menu.Item
                                                leftSection={<TimerGlyph size={18} />}
                                                closeMenuOnClick={false}
                                                onClick={() => setView("speed")}
                                                rightSection={
                                                    <Text size="xs" c="dimmed">
                                                        {speed.rate}× ›
                                                    </Text>
                                                }
                                            >
                                                Speed
                                            </Menu.Item>
                                        )}
                                        {compact && sound && (
                                            <Menu.Item
                                                onClick={sound.toggle}
                                                leftSection={
                                                    sound.muted ? (
                                                        <MutedGlyph size={18} />
                                                    ) : (
                                                        <SoundGlyph size={18} />
                                                    )
                                                }
                                            >
                                                {muteLabel}
                                            </Menu.Item>
                                        )}
                                        {phoneActions && menuItems && <Menu.Divider />}
                                        {menuItems}
                                        {compact && settings && (
                                            <>
                                                {(phoneActions || menuItems) && <Menu.Divider />}
                                                <div className={classes.menuPanel}>
                                                    {settings.panel}
                                                </div>
                                            </>
                                        )}
                                    </>
                                )}
                            </Menu.Dropdown>
                        </Menu>
                    )}
                </div>
            </StageBar>
        </>
    );
};
