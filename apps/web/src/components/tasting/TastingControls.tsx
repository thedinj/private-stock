"use client";

import { SegmentedControl, Stack, Text } from "@mantine/core";

import {
    CastGlyph,
    DieGlyph,
    OpenGlyph,
    ShowcaseGlyph,
    TimerGlyph,
} from "@/components/media/Glyph";
import type { StageFlashMessage } from "@/components/media/StageFlash";
import { TagKindGlyph } from "@/components/tags/TagKindGlyph";
import { RatingControl } from "@/components/RatingControl";
import type { StageCaptionContent } from "@/components/stage/StageCaption";
import { StageControls } from "@/components/stage/StageControls";
import { StageSuggestion } from "@/components/stage/StageSuggestion";
import type { UserMediaPatch } from "@/lib/api/userMedia";
import type { StageSuggestionCard } from "@/lib/stage/useStageSuggestion";
import {
    TASTING_LENGTH_DATA,
    snapTastingSeconds,
    type TastingSeconds,
} from "@/lib/tasting/lengths";

/**
 * The tasting's controls (§14g): what it shows and nothing it decides.
 *
 * The bar every player has (§14b "One player"), with the tasting's own additions: another moment,
 * the wall, and how long each item is shown. Seeking and speed stay in their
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

/** How long one kind of item is on the stage. */
const LengthChoice: React.FC<{
    label: string;
    value: TastingSeconds;
    onChange: (value: TastingSeconds) => void;
}> = ({ label, value, onChange }) => (
    <div>
        <Text size="xs" c="dimmed" mb={4}>
            {label}
        </Text>
        <SegmentedControl
            size="sm"
            value={String(value)}
            onChange={(chosen) => onChange(snapTastingSeconds(chosen, value))}
            data={TASTING_LENGTH_DATA}
        />
    </div>
);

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
    /** A menu of the bar's opened or closed: it holds the bar up and keeps the stage's keys off. */
    onChoosing: (open: boolean) => void;
    onClipSeconds: (value: TastingSeconds) => void;
    onPhotoSeconds: (value: TastingSeconds) => void;
    onTogglePlay: () => void;
    onPrevious: () => void;
    onNext: () => void;
    /** Moving about in the film on stage; disabled on a photograph. */
    jump: React.ComponentProps<typeof StageControls>["jump"];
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
    onChoosing,
    onClipSeconds,
    onPhotoSeconds,
    onTogglePlay,
    onPrevious,
    onNext,
    jump,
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

    return (
        <StageControls
            overlay
            contained
            hidden={hidden}
            onHover={onPointerOnControls}
            onChoosing={onChoosing}
            caption={caption}
            corner={[
                {
                    id: "open",
                    action: "open",
                    label: "Open this item",
                    glyph: <OpenGlyph />,
                    warms: itemId,
                    disabled: !hasItem,
                    onClick: onOpen,
                },
                ...(cast
                    ? [
                          {
                              id: "cast",
                              label: cast.label,
                              glyph: <CastGlyph />,
                              active: cast.active,
                              disabled: !hasItem && !cast.active,
                              onClick: cast.onCast,
                          },
                      ]
                    : []),
            ]}
            fullscreen={{ on: isFullscreen, toggle: onToggleFullscreen }}
            close={{ label: "Close the tasting", onClose }}
            suggestion={suggestion && <StageSuggestion {...suggestion} />}
            steps={{
                previous: hasItem ? onPrevious : null,
                next: hasItem ? onNext : null,
            }}
            play={{
                state: held ? "paused" : "playing",
                toggle: onTogglePlay,
                disabled: !hasItem,
            }}
            jump={jump}
            judge={
                judge && (
                    <RatingControl
                        large
                        rating={judge.rating}
                        favorite={judge.favorite}
                        onChange={judge.onOpinion}
                        celebration={judge.celebration}
                    />
                )
            }
            extras={[
                {
                    id: "moment",
                    action: "anotherMoment",
                    label: "Another moment",
                    glyph: <DieGlyph />,
                    disabled: !judge?.canReroll,
                    onPhone: "row",
                    onClick: () => judge?.onReroll(),
                },
                {
                    id: "tag",
                    action: "anyTag",
                    label: "Tag…",
                    glyph: <TagKindGlyph kind="tag" size={20} />,
                    disabled: !hasItem,
                    onClick: onTag,
                },
                {
                    id: "wall",
                    label: "Show as a wall",
                    glyph: <ShowcaseGlyph />,
                    onClick: onShowcase,
                },
            ]}
            speed={{
                rate: speed?.rate ?? 1,
                onRate: (rate) => speed?.onRate(rate),
                disabled: !speed,
            }}
            sound={{ muted, toggle: onToggleMute }}
            settings={{
                label: "How long each item is shown",
                glyph: <TimerGlyph />,
                panel: (
                    <Stack gap="sm">
                        <LengthChoice
                            label="Video clips"
                            value={clipSeconds}
                            onChange={onClipSeconds}
                        />
                        <LengthChoice
                            label="Photos"
                            value={photoSeconds}
                            onChange={onPhotoSeconds}
                        />
                    </Stack>
                ),
            }}
        />
    );
};
