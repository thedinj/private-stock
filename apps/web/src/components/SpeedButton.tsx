"use client";

import { Button, Group, Popover, Text } from "@mantine/core";

import { useAlternateSpeed } from "@/lib/playbackPrefs";
import { SPEEDS } from "@/lib/playbackRate";
import { useHoldToChoose } from "@/lib/useHoldToChoose";
import { actionKeys } from "@/lib/viewerKeys";

import classes from "./SkipButton.module.scss";

/**
 * The player's speed, as the jump buttons have their lengths (§14b).
 *
 * A press switches between 1× and the speed last chosen -- the slow look at a moment, or the
 * skim -- and back. Holding it, or right-clicking it, raises the strip of speeds from the button;
 * the one picked plays now and is what the press switches to from then on. Away from 1× the
 * button is lit, so a film left at half speed says so. `-` and `+` still step by quarters.
 */
export const SpeedButton: React.FC<{
    rate: number;
    onRate: (rate: number) => void;
    coarse: boolean;
    h?: number;
    miw?: number;
    className?: string;
    disabled?: boolean;
    /** The strip opened or closed: the tasting holds its bar up and its keys off meanwhile. */
    onChoosingChange?: (choosing: boolean) => void;
}> = ({ rate, onRate, coarse, h, miw, className, disabled = false, onChoosingChange }) => {
    const [alternate, setAlternate] = useAlternateSpeed();
    const { choosing, setChoosing, handlers } = useHoldToChoose(
        () => onRate(rate === 1 ? alternate : 1),
        onChoosingChange
    );

    const keys = actionKeys("speed").join(" or ");
    const label = `Speed ${rate}×. Press for ${rate === 1 ? alternate : 1}×, hold to choose (${keys})`;

    return (
        <Popover
            opened={choosing}
            onChange={setChoosing}
            position="top"
            withArrow
            withinPortal
            shadow="md"
        >
            <Popover.Target>
                <Button
                    variant={rate === 1 ? "subtle" : "light"}
                    color="brass"
                    size="compact-sm"
                    h={h}
                    miw={miw}
                    disabled={disabled}
                    className={className ? `${classes.skip} ${className}` : classes.skip}
                    {...handlers}
                    aria-label={label}
                    title={label}
                >
                    {rate}×
                </Button>
            </Popover.Target>
            <Popover.Dropdown p={6} maw="calc(100vw - 16px)">
                <Text size="xs" c="dimmed" px={4} pb={4}>
                    Speed
                </Text>
                <Group gap={2} role="radiogroup" aria-label="Speed">
                    {SPEEDS.map((choice) => (
                        <Button
                            key={choice}
                            role="radio"
                            aria-checked={choice === rate}
                            variant={choice === rate ? "filled" : "subtle"}
                            color="brass"
                            size="compact-sm"
                            h={coarse ? 44 : undefined}
                            miw={coarse ? 44 : 36}
                            px={6}
                            onClick={() => {
                                onRate(choice);
                                if (choice !== 1) setAlternate(choice);
                                setChoosing(false);
                            }}
                        >
                            {choice}×
                        </Button>
                    ))}
                </Group>
            </Popover.Dropdown>
        </Popover>
    );
};
