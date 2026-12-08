"use client";

import { Anchor, Badge, Chip, Group, SegmentedControl, Stack, Switch, Text } from "@mantine/core";

import {
    tagBrowsePictureSchema,
    tagBrowseRatingSchema,
    tagBrowseSizeSchema,
} from "@private-stock/core";

import { SectionLabel } from "@/components/media/SectionLabel";
import {
    activeTagFilters,
    NO_TAG_FILTERS,
    PICTURE_LABELS,
    RATING_LABELS,
    SIZE_LABELS,
    YES_NO_FILTERS,
    type TagBrowseView,
} from "@/lib/tagBrowseView";
import { TOUCH_SEGMENTS } from "@/lib/touchSegments";

/**
 * A Tags page's filters (§6 "Tags"), in the library panel's shapes: a column beside the list on
 * a wide screen, a drawer on a phone.
 *
 * Every answer carries how many tags it would leave, so an empty one is seen before it is
 * pressed. The questions narrow together; two answers to "how many" or "how rated" widen each
 * other, since a tag has one count and one average and asking for both at once would be nobody.
 */

interface TagFilterPanelProps {
    view: TagBrowseView;
    onChange: (patch: Partial<TagBrowseView>) => void;
    /** Tags per answer, keyed `question:answer`; undefined until the list has answered. */
    counts: Record<string, number> | undefined;
    touch?: boolean;
}

const Section: React.FC<{ label: string; count: number; children: React.ReactNode }> = ({
    label,
    count,
    children,
}) => (
    <Stack gap="xs">
        <Group gap={6}>
            <SectionLabel>{label}</SectionLabel>
            {count > 0 && (
                <Badge size="xs" circle variant="light" color="brass">
                    {count}
                </Badge>
            )}
        </Group>
        {children}
    </Stack>
);

interface ChoicesProps<T extends string> {
    options: readonly T[];
    labels: Record<T, string>;
    chosen: readonly T[];
    onToggle: (value: T) => void;
    count: (value: T) => number | undefined;
    touch: boolean;
}

const Choices = <T extends string>({
    options,
    labels,
    chosen,
    onToggle,
    count,
    touch,
}: ChoicesProps<T>) => (
    <Group gap={6}>
        {options.map((value) => (
            <Chip
                key={value}
                size={touch ? "md" : "xs"}
                styles={touch ? { label: { height: "2.75rem" } } : undefined}
                color="oak"
                variant="outline"
                checked={chosen.includes(value)}
                onChange={() => onToggle(value)}
            >
                {labels[value]}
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

export const TagFilterPanel: React.FC<TagFilterPanelProps> = ({
    view,
    onChange,
    counts,
    touch = false,
}) => {
    const count = (question: string) => (answer: string) => counts?.[`${question}:${answer}`];
    const withCount = (label: string, n: number | undefined) =>
        n === undefined ? label : `${label} ${n.toLocaleString()}`;

    return (
        <Stack gap="lg">
            <Section label="Your marks" count={view.favorite ? 1 : 0}>
                {/* Oxblood, the heart's colour, as the library's "Favourites only" is. */}
                <Switch
                    label={withCount("Favourites only", count("favorite")("yes"))}
                    color="oxblood"
                    size={touch ? "md" : "sm"}
                    checked={view.favorite}
                    onChange={(event) => onChange({ favorite: event.currentTarget.checked })}
                />
            </Section>

            <Section
                label="Has"
                count={YES_NO_FILTERS.filter(({ key }) => view[key] !== "any").length}
            >
                {YES_NO_FILTERS.map(({ key, label }) => (
                    <Stack key={key} gap={4}>
                        <Text size="sm" c="dimmed">
                            {label}
                        </Text>
                        <SegmentedControl
                            size="xs"
                            color="brass"
                            fullWidth
                            styles={touch ? TOUCH_SEGMENTS : undefined}
                            aria-label={`Has ${label.toLowerCase()}`}
                            value={view[key]}
                            onChange={(value) =>
                                onChange({
                                    [key]: value === "yes" || value === "no" ? value : "any",
                                })
                            }
                            data={[
                                { value: "any", label: "Any" },
                                { value: "yes", label: withCount("Yes", count(key)("yes")) },
                                { value: "no", label: withCount("No", count(key)("no")) },
                            ]}
                        />
                    </Stack>
                ))}
            </Section>

            <Section label="How many videos" count={view.size.length}>
                <Choices
                    options={tagBrowseSizeSchema.options}
                    labels={SIZE_LABELS}
                    chosen={view.size}
                    onToggle={(value) =>
                        onChange({ size: toggled(tagBrowseSizeSchema.options, view.size, value) })
                    }
                    count={count("size")}
                    touch={touch}
                />
            </Section>

            <Section label="Your average rating" count={view.rating.length}>
                <Choices
                    options={tagBrowseRatingSchema.options}
                    labels={RATING_LABELS}
                    chosen={view.rating}
                    onToggle={(value) =>
                        onChange({
                            rating: toggled(tagBrowseRatingSchema.options, view.rating, value),
                        })
                    }
                    count={count("rating")}
                    touch={touch}
                />
            </Section>

            <Section label="Picture" count={view.picture === "any" ? 0 : 1}>
                <Choices
                    options={tagBrowsePictureSchema.options}
                    labels={PICTURE_LABELS}
                    chosen={view.picture === "any" ? [] : [view.picture]}
                    onToggle={(value) =>
                        onChange({ picture: view.picture === value ? "any" : value })
                    }
                    count={count("picture")}
                    touch={touch}
                />
            </Section>

            {/* Only the drawer's: beside the list, the chips have theirs. */}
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
