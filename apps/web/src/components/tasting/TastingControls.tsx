"use client";

import { Button, Group, Menu, Popover, SegmentedControl, Stack, Text } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";

import {
    CastGlyph,
    CheckGlyph,
    CloseGlyph,
    DieGlyph,
    FullscreenGlyph,
    MoreGlyph,
    MutedGlyph,
    NextGlyph,
    OpenGlyph,
    PauseGlyph,
    PlayGlyph,
    PreviousGlyph,
    ShowcaseGlyph,
    SoundGlyph,
    TimerGlyph,
} from "@/components/media/Glyph";
import type { StageFlashMessage } from "@/components/media/StageFlash";
import { TagKindGlyph } from "@/components/tags/TagKindGlyph";
import { RatingControl } from "@/components/RatingControl";
import { SkipButton } from "@/components/SkipButton";
import { StageBar } from "@/components/stage/StageBar";
import { StageButton } from "@/components/stage/StageButton";
import { StageCaption, type StageCaptionContent } from "@/components/stage/StageCaption";
import { StageCorner } from "@/components/stage/StageCorner";
import { StageSuggestion } from "@/components/stage/StageSuggestion";
import type { UserMediaPatch } from "@/lib/api/userMedia";
import { SPEEDS } from "@/lib/playbackRate";
import { SKIP_CHOICES, type SkipSeconds } from "@/lib/skipLengths";
import type { StageSuggestionCard } from "@/lib/stage/useStageSuggestion";
import {
    TASTING_LENGTH_DATA,
    snapTastingSeconds,
    type TastingSeconds,
} from "@/lib/tasting/lengths";
import { TOUCH_TARGET } from "@/theme";

import stage from "@/components/stage/Stage.module.scss";

/**
 * The tasting's controls (§14g): what it shows and nothing it decides.
 *
 * The viewer's overlay (§14b "One overlay"): the caption and the ways out across the top, and one
 * bar at the bottom, with the performer it asks about over it. Seeking and speed stay in their
 * places, dimmed, on a photograph and wherever else they mean nothing, so that nothing shifts
 * under a thumb as the set changes kind.
 */

/** What can be said about the item on stage, and the controls that say it. */
interface TastingJudge {
    rating: number | null;
    favorite: boolean;
    onOpinion: (patch: UserMediaPatch) => void;
    /** The press being celebrated, for the controls' own burst. */
    celebration: StageFlashMessage | null;
    /** A film: another moment can be shown. */
    canReroll: boolean;
    onReroll: () => void;
}

/** Moving about in the film on stage. */
interface TastingSkip {
    backSeconds: SkipSeconds;
    forwardSeconds: SkipSeconds;
    onBackSeconds: (seconds: SkipSeconds) => void;
    onForwardSeconds: (seconds: SkipSeconds) => void;
    onSkip: (ms: number) => void;
    /** False on a photograph. */
    possible: boolean;
}

interface TastingControlsProps {
    hidden: boolean;
    caption: StageCaptionContent | null;
    held: boolean;
    muted: boolean;
    /** The item on stage for the item-shaped controls to act on, if there is one. */
    itemId: string | null;
    isFullscreen: boolean;
    clipSeconds: TastingSeconds;
    photoSeconds: TastingSeconds;
    /** A menu of the bar's is open, which holds it up and keeps the stage's keys off it. */
    menu: "settings" | "speed" | null;
    onMenu: (menu: "settings" | "speed" | null) => void;
    onClipSeconds: (value: TastingSeconds) => void;
    onPhotoSeconds: (value: TastingSeconds) => void;
    onTogglePlay: () => void;
    onPrevious: () => void;
    onNext: () => void;
    skip: TastingSkip;
    /** Null where the speed is not ours to set: a photograph, a TV. */
    speed: { rate: number; onRate: (rate: number) => void } | null;
    onToggleMute: () => void;
    onOpen: () => void;
    /** The box for a tag of any kind. */
    onTag: () => void;
    onShowcase: () => void;
    onToggleFullscreen: () => void;
    onClose: () => void;
    /** The pointer is over the controls, which holds them up. */
    onPointerOnControls: (on: boolean) => void;
    /**
     * Tasting on a TV (§14g, "On a TV"), where one can be reached: whether it is, what the
     * control says, and what it does -- start it, or stop casting. Null where there is no TV.
     */
    cast: { active: boolean; label: string; onCast: () => void } | null;
    /** Null while there is no item to judge. */
    judge: TastingJudge | null;
    suggestion: StageSuggestionCard | null;
}

export const TastingControls: React.FC<TastingControlsProps> = ({
    hidden,
    caption,
    held,
    muted,
    itemId,
    isFullscreen,
    clipSeconds,
    photoSeconds,
    menu,
    onMenu,
    onClipSeconds,
    onPhotoSeconds,
    onTogglePlay,
    onPrevious,
    onNext,
    skip,
    speed,
    onToggleMute,
    onOpen,
    onTag,
    onShowcase,
    onToggleFullscreen,
    onClose,
    onPointerOnControls,
    cast,
    judge,
    suggestion,
}) => {
    const hasItem = itemId !== null;
    /** A phone: the transport keeps the row, and the rest goes into "more", as in the viewer. */
    const compact = useMediaQuery("(max-width: 48em)") ?? false;
    /** Upright, a phone gives the glasses a row of their own; on its side it has no height to. */
    const narrow = useMediaQuery("(max-width: 36em)") ?? false;
    const coarse = useMediaQuery("(pointer: coarse)") ?? false;
    const pointer = {
        // A finger that tapped is not a pointer resting.
        onPointerEnter: (event: React.PointerEvent) =>
            onPointerOnControls(event.pointerType !== "touch"),
        onPointerLeave: () => onPointerOnControls(false),
        // Clicks on the controls are not clicks on the picture, which holds the show.
        onClick: (event: React.MouseEvent) => event.stopPropagation(),
        onPointerDown: (event: React.PointerEvent) => event.stopPropagation(),
    };

    const rating = judge && (
        <RatingControl
            large
            rating={judge.rating}
            favorite={judge.favorite}
            onChange={judge.onOpinion}
            celebration={judge.celebration}
        />
    );

    const lengths = (
        <>
            <div>
                <Text size="xs" c="dimmed" mb={4}>
                    Video clips
                </Text>
                <SegmentedControl
                    size="sm"
                    value={String(clipSeconds)}
                    onChange={(value) => onClipSeconds(snapTastingSeconds(value, clipSeconds))}
                    data={TASTING_LENGTH_DATA}
                />
            </div>
            <div>
                <Text size="xs" c="dimmed" mb={4}>
                    Photos
                </Text>
                <SegmentedControl
                    size="sm"
                    value={String(photoSeconds)}
                    onChange={(value) => onPhotoSeconds(snapTastingSeconds(value, photoSeconds))}
                    data={TASTING_LENGTH_DATA}
                />
            </div>
        </>
    );

    const muteLabel = muted ? "Unmute" : "Mute";
    const muteGlyph = muted ? <MutedGlyph /> : <SoundGlyph />;

    return (
        <>
            {caption && <StageCaption {...caption} hidden={hidden} cornerButtons={cast ? 4 : 3} />}

            <StageCorner hidden={hidden} {...pointer}>
                <StageButton
                    action="open"
                    label="Open this item"
                    warms={itemId}
                    disabled={!hasItem}
                    onClick={onOpen}
                >
                    <OpenGlyph />
                </StageButton>
                {cast && (
                    <StageButton
                        label={cast.label}
                        active={cast.active}
                        disabled={!hasItem && !cast.active}
                        onClick={cast.onCast}
                    >
                        <CastGlyph />
                    </StageButton>
                )}
                <StageButton
                    action="fullscreen"
                    label={isFullscreen ? "Leave full screen" : "Full screen"}
                    onClick={onToggleFullscreen}
                >
                    <FullscreenGlyph />
                </StageButton>
                <StageButton action="close" label="Close the tasting" onClick={onClose}>
                    <CloseGlyph />
                </StageButton>
            </StageCorner>

            <StageBar overlay hidden={hidden} {...pointer}>
                {suggestion && <StageSuggestion {...suggestion} />}
                {narrow && rating && <div className={stage.judgeRow}>{rating}</div>}

                <div className={stage.row}>
                    <StageButton
                        action="previous"
                        label="Previous item"
                        disabled={!hasItem}
                        onClick={onPrevious}
                    >
                        <PreviousGlyph />
                    </StageButton>
                    <SkipButton
                        direction="back"
                        seconds={skip.backSeconds}
                        choices={SKIP_CHOICES}
                        onChoose={skip.onBackSeconds}
                        hotkey="j"
                        size={TOUCH_TARGET}
                        coarse={coarse}
                        className={stage.button}
                        disabled={!skip.possible}
                        onSkip={() => skip.onSkip(-skip.backSeconds * 1_000)}
                    />
                    <StageButton
                        action="play"
                        label={held ? "Play" : "Pause"}
                        disabled={!hasItem}
                        onClick={onTogglePlay}
                    >
                        {held ? <PlayGlyph /> : <PauseGlyph />}
                    </StageButton>
                    <SkipButton
                        direction="forward"
                        seconds={skip.forwardSeconds}
                        choices={SKIP_CHOICES}
                        onChoose={skip.onForwardSeconds}
                        hotkey="l"
                        size={TOUCH_TARGET}
                        coarse={coarse}
                        className={stage.button}
                        disabled={!skip.possible}
                        onSkip={() => skip.onSkip(skip.forwardSeconds * 1_000)}
                    />
                    <StageButton
                        action="next"
                        label="Next item"
                        disabled={!hasItem}
                        onClick={onNext}
                    >
                        <NextGlyph />
                    </StageButton>

                    <div className={stage.spring} />
                    {!narrow && rating}
                    {!narrow && <div className={stage.spring} />}

                    <StageButton
                        action="anotherMoment"
                        label="Another moment"
                        disabled={!judge?.canReroll}
                        onClick={() => judge?.onReroll()}
                    >
                        <DieGlyph />
                    </StageButton>

                    {!compact && (
                        <>
                            <StageButton
                                action="anyTag"
                                label="Tag…"
                                disabled={!hasItem}
                                onClick={onTag}
                            >
                                <TagKindGlyph kind="tag" size={20} />
                            </StageButton>
                            <Menu
                                opened={menu === "speed"}
                                onChange={(open) => onMenu(open ? "speed" : null)}
                                position="top-end"
                                withinPortal
                            >
                                <Menu.Target>
                                    <Button
                                        variant="subtle"
                                        color="brass"
                                        size="compact-sm"
                                        h={TOUCH_TARGET}
                                        miw={TOUCH_TARGET}
                                        className={stage.button}
                                        disabled={!speed}
                                        title="Playback speed (− +)"
                                        aria-label="Playback speed"
                                    >
                                        {speed?.rate ?? 1}×
                                    </Button>
                                </Menu.Target>
                                <Menu.Dropdown>
                                    {SPEEDS.map((choice) => (
                                        <Menu.Item
                                            key={choice}
                                            onClick={() => speed?.onRate(Number(choice))}
                                            rightSection={
                                                Number(choice) === speed?.rate ? (
                                                    <CheckGlyph size={16} />
                                                ) : null
                                            }
                                        >
                                            {choice}×
                                        </Menu.Item>
                                    ))}
                                </Menu.Dropdown>
                            </Menu>
                            <StageButton action="mute" label={muteLabel} onClick={onToggleMute}>
                                {muteGlyph}
                            </StageButton>
                            <StageButton label="Show as a wall" onClick={onShowcase}>
                                <ShowcaseGlyph />
                            </StageButton>
                        </>
                    )}

                    <Popover
                        opened={menu === "settings"}
                        onChange={(open) => onMenu(open ? "settings" : null)}
                        position="top-end"
                        withArrow
                        shadow="md"
                    >
                        <Popover.Target>
                            {/* The popover's anchor; the button inside carries the tooltip. */}
                            <span>
                                <StageButton
                                    label={compact ? "More" : "How long each item is shown"}
                                    active={menu === "settings"}
                                    onClick={() => onMenu(menu === "settings" ? null : "settings")}
                                >
                                    {compact ? <MoreGlyph /> : <TimerGlyph />}
                                </StageButton>
                            </span>
                        </Popover.Target>
                        <Popover.Dropdown {...pointer}>
                            <Stack gap="sm" maw="calc(100vw - 48px)">
                                {compact && (
                                    <>
                                        <Button
                                            variant="light"
                                            h={TOUCH_TARGET}
                                            leftSection={<TagKindGlyph kind="tag" size={20} />}
                                            disabled={!hasItem}
                                            onClick={onTag}
                                        >
                                            Tag…
                                        </Button>
                                        <Group gap="xs" grow>
                                            <Button
                                                variant="light"
                                                h={TOUCH_TARGET}
                                                leftSection={muteGlyph}
                                                onClick={onToggleMute}
                                            >
                                                {muteLabel}
                                            </Button>
                                            <Button
                                                variant="light"
                                                h={TOUCH_TARGET}
                                                leftSection={<ShowcaseGlyph />}
                                                onClick={onShowcase}
                                            >
                                                Wall
                                            </Button>
                                        </Group>
                                        {speed && (
                                            <div>
                                                <Text size="xs" c="dimmed" mb={4}>
                                                    Speed
                                                </Text>
                                                <Group gap={4}>
                                                    {SPEEDS.map((choice) => (
                                                        <Button
                                                            key={choice}
                                                            variant={
                                                                Number(choice) === speed.rate
                                                                    ? "filled"
                                                                    : "subtle"
                                                            }
                                                            color="brass"
                                                            size="compact-sm"
                                                            h={TOUCH_TARGET}
                                                            miw={56}
                                                            onClick={() =>
                                                                speed.onRate(Number(choice))
                                                            }
                                                        >
                                                            {choice}×
                                                        </Button>
                                                    ))}
                                                </Group>
                                            </div>
                                        )}
                                    </>
                                )}
                                {lengths}
                            </Stack>
                        </Popover.Dropdown>
                    </Popover>
                </div>
            </StageBar>
        </>
    );
};
