import {
    Box,
    Group,
    Input,
    SegmentedControl,
    Stack,
    Text,
    TextInput,
    UnstyledButton,
} from "@mantine/core";

import {
    clampMarkLetters,
    markColors,
    markEmblems,
    type AccountMark as Mark,
    type MarkColor,
    type MarkEmblem,
} from "@private-stock/core";

import { AccountMark } from "@/components/shell/AccountMark";
import { MARK_COLORS } from "@/theme";

import classes from "./MarkPicker.module.scss";

/**
 * Choosing your mark (§12c "Your mark"): letters or an emblem, and a color.
 */

/** What is on the form. Both halves are held, so going to look at the other loses nothing. */
export interface MarkDraft {
    kind: "letters" | "emblem";
    letters: string;
    emblem: MarkEmblem;
    color: MarkColor | null;
}

export const draftOf = (mark: Mark): MarkDraft => ({
    kind: mark.emblem ? "emblem" : "letters",
    letters: mark.letters ?? "",
    emblem: mark.emblem ?? markEmblems[0],
    color: mark.color,
});

export const markFrom = (draft: MarkDraft): Mark => ({
    letters: clampMarkLetters(draft.letters) || null,
    emblem: draft.kind === "emblem" ? draft.emblem : null,
    color: draft.color,
});

const EMBLEM_NAMES: Record<MarkEmblem, string> = {
    coupe: "Coupe",
    bottle: "Bottle",
    corkscrew: "Corkscrew",
    grapes: "Grapes",
    key: "Key",
    candle: "Candle",
    spade: "Spade",
    club: "Club",
    diamond: "Diamond",
    die: "Die",
    knight: "Knight",
    hat: "Top hat",
    bowTie: "Bow tie",
    mask: "Mask",
    record: "Record",
    umbrella: "Umbrella",
    moon: "Moon",
    star: "Star",
    flame: "Flame",
    leaf: "Leaf",
    moth: "Moth",
    fish: "Fish",
    cat: "Cat",
    owl: "Owl",
};

const COLOR_NAMES: Record<MarkColor, string> = {
    gold: "Gold",
    cream: "Cream",
    copper: "Copper",
    rose: "Rose",
    plum: "Plum",
    slate: "Slate",
    sky: "Sky",
    jade: "Jade",
    moss: "Moss",
};

const Choice: React.FC<{
    label: string;
    chosen: boolean;
    onChoose: () => void;
    children: React.ReactNode;
}> = ({ label, chosen, onChoose, children }) => (
    <UnstyledButton
        className={classes.choice}
        aria-label={label}
        aria-pressed={chosen}
        title={label}
        onClick={onChoose}
    >
        {children}
    </UnstyledButton>
);

interface MarkPickerProps {
    /** The name as typed so far: its first letter is the mark when none is chosen. */
    name: string;
    draft: MarkDraft;
    onChange: (draft: MarkDraft) => void;
}

export const MarkPicker: React.FC<MarkPickerProps> = ({ name, draft, onChange }) => {
    const mark = markFrom(draft);
    const set = (patch: Partial<MarkDraft>) => onChange({ ...draft, ...patch });

    return (
        <Stack gap="sm">
            <Group gap="md" wrap="nowrap">
                <AccountMark name={name} mark={mark} size={72} />
                <Box miw={0}>
                    <Text size="sm" fw={500}>
                        Your mark
                    </Text>
                    <Text size="xs" c="dimmed">
                        Stands for you at the top of every page, and beside your name in Household.
                    </Text>
                </Box>
            </Group>

            <SegmentedControl
                className={classes.kind}
                aria-label="What your mark shows"
                value={draft.kind}
                onChange={(kind) => set({ kind: kind === "emblem" ? "emblem" : "letters" })}
                data={[
                    { value: "letters", label: "Letters" },
                    { value: "emblem", label: "Emblem" },
                ]}
            />

            {draft.kind === "letters" ? (
                <TextInput
                    label="Letters or emoji"
                    description="One or two. Left empty, it is the first letter of your name."
                    value={draft.letters}
                    onChange={(event) => {
                        const typed = event.currentTarget.value;
                        // Cutting a character still being composed would end the composition.
                        const composing =
                            event.nativeEvent instanceof InputEvent &&
                            event.nativeEvent.isComposing;

                        set({ letters: composing ? typed : clampMarkLetters(typed) });
                    }}
                    onBlur={() => set({ letters: clampMarkLetters(draft.letters) })}
                    classNames={{ input: classes.letters }}
                />
            ) : (
                <Input.Wrapper label="Emblem" labelElement="div">
                    <div className={classes.choices} role="group" aria-label="Emblem">
                        {markEmblems.map((emblem) => (
                            <Choice
                                key={emblem}
                                label={EMBLEM_NAMES[emblem]}
                                chosen={draft.emblem === emblem}
                                onChoose={() => set({ emblem })}
                            >
                                <AccountMark name={name} mark={{ ...mark, emblem }} size={34} />
                            </Choice>
                        ))}
                    </div>
                </Input.Wrapper>
            )}

            <Input.Wrapper label="Colour" labelElement="div">
                <div className={classes.choices} role="group" aria-label="Colour">
                    <Choice
                        label="House colour"
                        chosen={draft.color === null}
                        onChoose={() => set({ color: null })}
                    >
                        <span className={classes.swatch} data-house />
                    </Choice>
                    {markColors.map((color) => (
                        <Choice
                            key={color}
                            label={COLOR_NAMES[color]}
                            chosen={draft.color === color}
                            onChoose={() => set({ color })}
                        >
                            <span
                                className={classes.swatch}
                                style={{ backgroundColor: MARK_COLORS[color] }}
                            />
                        </Choice>
                    ))}
                </div>
                <Text size="xs" c="dimmed">
                    {draft.color === null
                        ? "House colour: whatever colour the room you are in uses."
                        : `${COLOR_NAMES[draft.color]}, in every room.`}
                </Text>
            </Input.Wrapper>
        </Stack>
    );
};
