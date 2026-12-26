"use client";

import { useState } from "react";
import { Anchor, Chip, Group, Stack, Text } from "@mantine/core";

import {
    allowsPrivate,
    canHonor,
    isDescribedKind,
    tagBrowsePictureSchema,
    tagBrowseRatingSchema,
    tagBrowseSharpnessSchema,
    tagBrowseSizeSchema,
    tagBrowseYesNoSchema,
    tagScopeSchema,
} from "@private-stock/core";

import { SectionHeading } from "@/components/library/SectionHeading";
import { FilterRow } from "@/components/library/FilterRow";
import { MarkLabel } from "@/components/library/MarkLabel";
import { TriChip } from "@/components/library/TriChip";
import { useAuth } from "@/lib/api/AuthProvider";
import { markChipState, nextMark } from "@/lib/markChip";
import {
    activeTagFilters,
    LINKS_LABELS,
    NAMED_LABELS,
    NO_TAG_FILTERS,
    PICTURE_LABELS,
    RATING_LABELS,
    SCOPE_LABELS,
    SHARPNESS_LABELS,
    SIZE_LABELS,
    YES_NO_FILTERS,
    type TagBrowseView,
} from "@/lib/tagBrowseView";

import { KeywordPicker } from "./KeywordPicker";

/**
 * A Tags page's filters (§6 "Tags: one filter column"), built from the library panel's own
 * parts: section headings that count what is on, and closed rows that state their value in
 * brass and open to change it, one at a time.
 *
 * The same column whichever view is showing, so switching views never
 * changes what is asked. Every answer carries how many tags it would leave, so an
 * empty one is seen before it is pressed. The questions narrow together; two answers to one
 * question widen each other, since a tag has one count and one average.
 *
 * How sharp a tag's picture is sits last, in "The picture", closed like everything else: it is
 * there for an evening of tidying and says nothing on any tile or row the rest of the time.
 */

interface TagFilterPanelProps {
    /** The facet listed: performers and sources are also asked for by their keywords (§6). */
    kind: string;
    view: TagBrowseView;
    onChange: (patch: Partial<TagBrowseView>) => void;
    /** Tags per answer, keyed `question:answer`; undefined until the list has answered. */
    counts: Record<string, number> | undefined;
    touch?: boolean;
}

interface Answer<T extends string> {
    value: T;
    label: string;
}

interface AnswersProps<T extends string> {
    answers: Answer<T>[];
    chosen: readonly T[];
    onToggle: (value: T) => void;
    count: (value: T) => number | undefined;
    touch: boolean;
}

/** The answers inside an open row: the library's chips, each with the tags it would leave. */
const Answers = <T extends string>({
    answers,
    chosen,
    onToggle,
    count,
    touch,
}: AnswersProps<T>) => (
    <Group gap={6}>
        {answers.map(({ value, label }) => (
            <Chip
                key={value}
                size={touch ? "md" : "xs"}
                styles={touch ? { label: { height: "2.75rem" } } : undefined}
                color="oak"
                variant="outline"
                checked={chosen.includes(value)}
                onChange={() => onToggle(value)}
            >
                {label}
                {count(value) !== undefined && (
                    <Text span inherit c="dimmed" ml={6}>
                        {count(value)?.toLocaleString()}
                    </Text>
                )}
            </Chip>
        ))}
    </Group>
);

/** A list with one answer added, or taken out; in the schema's order, as the address reads it. */
const toggled = <T extends string>(options: readonly T[], chosen: T[], value: T): T[] =>
    options.filter((option) => (option === value) !== chosen.includes(option));

const labelled = <T extends string>(options: readonly T[], labels: Record<T, string>) =>
    options.map((value) => ({ value, label: labels[value] }));

/** What a row says while closed: its answers, joined, or nothing when none is chosen. */
const stated = <T extends string>(chosen: readonly T[], labels: Record<T, string>) =>
    chosen.length === 0 ? null : chosen.map((value) => labels[value]).join(", ");

const AVERAGE_LABELS = { ...RATING_LABELS, none: "No average yet" };

const SIZE_SHORT: Record<keyof typeof SIZE_LABELS, string> = {
    none: "None",
    one: "1",
    few: "2–9",
    some: "10–49",
    many: "50 and up",
};

export const TagFilterPanel: React.FC<TagFilterPanelProps> = ({
    kind,
    view,
    onChange,
    counts,
    touch = false,
}) => {
    const { hasScope } = useAuth();
    // One row open at a time, as in the library: the column stays a list of what is set.
    const [openRow, setOpenRow] = useState<string | null>(null);
    const toggleRow = (row: string) => () => setOpenRow((open) => (open === row ? null : row));
    const count = (question: string) => (answer: string) => counts?.[`${question}:${answer}`];
    // The count of what the chip is showing, or -- off -- of what one click would show.
    const favourites = count("favorite")(view.favorite === "no" ? "no" : "yes");
    const honours = count("honored")(view.honored === "no" ? "no" : "yes");

    const onCount = YES_NO_FILTERS.filter(({ key }) => view[key] !== "any").length;
    const pictureCount = (view.picture === "any" ? 0 : 1) + (view.sharpness.length > 0 ? 1 : 0);

    return (
        <Stack gap="lg">
            {isDescribedKind(kind) && (
                <KeywordPicker kind={kind} view={view} onChange={onChange} touch={touch} />
            )}

            {/* Those only their faces group (§6 "Mystery performers"): with the most videos first,
                the ones most worth finding a name for. */}
            {kind === "performer" && (
                <Stack gap="xs">
                    <SectionHeading label="Their name" count={view.named === "any" ? 0 : 1} />
                    <Answers
                        answers={labelled(tagBrowseYesNoSchema.options, NAMED_LABELS)}
                        chosen={view.named === "any" ? [] : [view.named]}
                        onToggle={(value) =>
                            onChange({ named: view.named === value ? "any" : value })
                        }
                        count={count("named")}
                        touch={touch}
                    />
                </Stack>
            )}

            {/* The web addresses kept with it, whatever the facet (§6 "A tag's links"). */}
            <Stack gap="xs">
                <SectionHeading label="Links" count={view.links === "any" ? 0 : 1} />
                <Answers
                    answers={labelled(tagBrowseYesNoSchema.options, LINKS_LABELS)}
                    chosen={view.links === "any" ? [] : [view.links]}
                    onToggle={(value) => onChange({ links: view.links === value ? "any" : value })}
                    count={count("links")}
                    touch={touch}
                />
            </Stack>

            {allowsPrivate(kind) && (
                <Stack gap="xs">
                    <SectionHeading label="Who sees it" count={view.scope === "any" ? 0 : 1} />
                    <Answers
                        answers={labelled(tagScopeSchema.options, SCOPE_LABELS)}
                        chosen={view.scope === "any" ? [] : [view.scope]}
                        onToggle={(value) =>
                            onChange({ scope: view.scope === value ? "any" : value })
                        }
                        count={count("scope")}
                        touch={touch}
                    />
                </Stack>
            )}

            <Stack gap="xs">
                <SectionHeading
                    label="Your marks"
                    count={
                        (view.favorite !== "any" ? 1 : 0) +
                        (view.honored !== "any" ? 1 : 0) +
                        (view.rating.length > 0 ? 1 : 0)
                    }
                />
                {/* The library's three-state ♥ (§14e): favourites, then everything but them,
                    then off. Oxblood, the heart's colour, as it is there. */}
                <Group gap={6}>
                    <TriChip
                        accent="oxblood"
                        name="Favourites"
                        display={<MarkLabel mark="favorite">Favourites</MarkLabel>}
                        count={favourites}
                        touch={touch}
                        state={markChipState(view.favorite === "any" ? null : view.favorite)}
                        onCycle={() =>
                            onChange({
                                favorite:
                                    nextMark(view.favorite === "any" ? null : view.favorite) ??
                                    "any",
                                // Honors imply the heart, so "not favourites" beside them is
                                // always an empty list.
                                ...(view.favorite === "yes" && view.honored === "yes"
                                    ? { honored: "any" as const }
                                    : {}),
                            })
                        }
                    />
                    {canHonor(kind) && (
                        <TriChip
                            accent="oxblood"
                            name="Honours"
                            display={<MarkLabel mark="honored">Honours</MarkLabel>}
                            count={honours}
                            touch={touch}
                            state={markChipState(view.honored === "any" ? null : view.honored)}
                            onCycle={() =>
                                onChange({
                                    honored:
                                        nextMark(view.honored === "any" ? null : view.honored) ??
                                        "any",
                                    ...(view.honored === "any" && view.favorite === "no"
                                        ? { favorite: "any" as const }
                                        : {}),
                                })
                            }
                        />
                    )}
                </Group>
                <FilterRow
                    label="Your average"
                    value={stated(view.rating, AVERAGE_LABELS)}
                    open={openRow === "rating"}
                    onToggle={toggleRow("rating")}
                >
                    <Answers
                        answers={labelled(tagBrowseRatingSchema.options, AVERAGE_LABELS)}
                        chosen={view.rating}
                        onToggle={(value) =>
                            onChange({
                                rating: toggled(tagBrowseRatingSchema.options, view.rating, value),
                            })
                        }
                        count={count("rating")}
                        touch={touch}
                    />
                </FilterRow>
            </Stack>

            <Stack gap="xs">
                <SectionHeading
                    label="What it is on"
                    count={
                        onCount +
                        (view.size.length > 0 ? 1 : 0) +
                        (view.unused ? 1 : 0) +
                        (view.duplicates ? 1 : 0)
                    }
                />
                <Stack gap={2}>
                    <FilterRow
                        label="How many videos"
                        value={stated(view.size, SIZE_SHORT)}
                        open={openRow === "size"}
                        onToggle={toggleRow("size")}
                    >
                        <Answers
                            answers={labelled(tagBrowseSizeSchema.options, SIZE_SHORT)}
                            chosen={view.size}
                            onToggle={(value) =>
                                onChange({
                                    size: toggled(tagBrowseSizeSchema.options, view.size, value),
                                })
                            }
                            count={count("size")}
                            touch={touch}
                        />
                    </FilterRow>
                    {YES_NO_FILTERS.map(({ key, label, yes, no }) => {
                        const answers = [
                            { value: "yes" as const, label: yes },
                            { value: "no" as const, label: no },
                        ];

                        return (
                            <FilterRow
                                key={key}
                                label={key === "clips" ? "Your clips" : label}
                                value={
                                    answers.find((answer) => answer.value === view[key])?.label ??
                                    null
                                }
                                open={openRow === key}
                                onToggle={toggleRow(key)}
                            >
                                <Answers
                                    answers={answers}
                                    chosen={view[key] === "any" ? [] : [view[key]]}
                                    onToggle={(value) =>
                                        onChange({ [key]: view[key] === value ? "any" : value })
                                    }
                                    count={count(key)}
                                    touch={touch}
                                />
                            </FilterRow>
                        );
                    })}
                </Stack>
                {/* On no item or clip, and left out of every other list (§6 "Tidying the vocabulary"). */}
                <Answers
                    answers={[{ value: "yes" as const, label: "Unused" }]}
                    chosen={view.unused ? ["yes"] : []}
                    onToggle={() => onChange({ unused: !view.unused })}
                    count={count("unused")}
                    touch={touch}
                />
                {view.unused && (
                    <Text size="xs" c="dimmed">
                        On no item or clip. Tick several in the Table to delete them together.
                    </Text>
                )}
                {/* The pairs waiting on Same person?, which are administrators' (§5f). */}
                {kind === "performer" && hasScope("admin") && (
                    <Answers
                        answers={[{ value: "yes" as const, label: "Possible duplicates" }]}
                        chosen={view.duplicates ? ["yes"] : []}
                        onToggle={() => onChange({ duplicates: !view.duplicates })}
                        count={count("duplicates")}
                        touch={touch}
                    />
                )}
            </Stack>

            <Stack gap="xs">
                <SectionHeading label="The picture" count={pictureCount} />
                <Stack gap={2}>
                    <FilterRow
                        label="Whose choice"
                        value={view.picture === "any" ? null : PICTURE_LABELS[view.picture]}
                        open={openRow === "picture"}
                        onToggle={toggleRow("picture")}
                    >
                        <Answers
                            answers={labelled(tagBrowsePictureSchema.options, PICTURE_LABELS)}
                            chosen={view.picture === "any" ? [] : [view.picture]}
                            onToggle={(value) =>
                                onChange({ picture: view.picture === value ? "any" : value })
                            }
                            count={count("picture")}
                            touch={touch}
                        />
                    </FilterRow>
                    <FilterRow
                        label="Sharpness"
                        value={stated(view.sharpness, SHARPNESS_LABELS)}
                        open={openRow === "sharpness"}
                        onToggle={toggleRow("sharpness")}
                    >
                        <Answers
                            answers={labelled(tagBrowseSharpnessSchema.options, SHARPNESS_LABELS)}
                            chosen={view.sharpness}
                            onToggle={(value) =>
                                onChange({
                                    sharpness: toggled(
                                        tagBrowseSharpnessSchema.options,
                                        view.sharpness,
                                        value
                                    ),
                                })
                            }
                            count={count("sharpness")}
                            touch={touch}
                        />
                        <Text size="xs" c="dimmed">
                            Source pixels the picture spans: sharp is 600 or more, a tile&rsquo;s
                            width; grainy is under 300.
                        </Text>
                    </FilterRow>
                </Stack>
            </Stack>

            {/* Only the drawer's: over the list, the chips have theirs. */}
            {touch && activeTagFilters(view).length > 0 && (
                <Anchor
                    component="button"
                    type="button"
                    size="sm"
                    c="dimmed"
                    mih="2.75rem"
                    onClick={() => onChange(NO_TAG_FILTERS)}
                >
                    Clear all
                </Anchor>
            )}
        </Stack>
    );
};
