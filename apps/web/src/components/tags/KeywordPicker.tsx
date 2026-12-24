"use client";

import { useState } from "react";
import { Group, SegmentedControl, Stack, Text } from "@mantine/core";

import { normalizeName, type DescribedKind } from "@private-stock/core";

import { SectionHeading } from "@/components/library/SectionHeading";
import { TriChip } from "@/components/library/TriChip";
import { SearchInput } from "@/components/SearchInput";
import { useKeywordsInUse } from "@/lib/api/tagKeywords";
import { facetLabel, facetLabelPlural } from "@/lib/facetLabels";
import { cyclePick, pickState, type KeywordPicks } from "@/lib/keywordPicks";
import { TOUCH_SEGMENTS } from "@/lib/touchSegments";

/**
 * "Performer is tagged" (§6 "Keywords on performers and sources"): the filter section that asks
 * for performers, or sources, by the keywords on them. The library's panel and the Tags pages'
 * both show it, so the same question is asked the same way in either.
 *
 * Only keywords that are on some performer are offered, the most used first, and with none the
 * section is not there. The counts are of performers, never of items.
 */

/** Past this many, the rest are found by typing. */
const CHIPS_SHOWN = 12;

interface KeywordPickerProps {
    kind: DescribedKind;
    picks: KeywordPicks;
    onChange: (picks: KeywordPicks) => void;
    touch?: boolean;
}

export const KeywordPicker: React.FC<KeywordPickerProps> = ({
    kind,
    picks,
    onChange,
    touch = false,
}) => {
    const { data } = useKeywordsInUse(kind);
    const [search, setSearch] = useState("");
    const keywords = data?.keywords ?? [];
    const known = new Set(keywords.map((keyword) => keyword.tagId));
    /** Picked, but gone or somebody else's: still drawn, so it can be taken off. */
    const unknown = data ? [...picks.with, ...picks.without].filter((id) => !known.has(id)) : [];

    if (keywords.length === 0 && unknown.length === 0) return null;

    const typed = normalizeName(search);
    const shown = keywords.filter((keyword, index) =>
        typed === ""
            ? index < CHIPS_SHOWN || pickState(picks, keyword.tagId) !== "off"
            : [keyword.name, ...keyword.aliases].some((name) => normalizeName(name).includes(typed))
    );
    const one = facetLabel(kind);

    return (
        <Stack gap={6}>
            <SectionHeading
                label={`${one} is tagged`}
                count={picks.with.length + picks.without.length}
            />

            {keywords.length > CHIPS_SHOWN && (
                <SearchInput
                    size={touch ? "md" : "xs"}
                    placeholder={`Find among ${keywords.length.toLocaleString()} keywords…`}
                    aria-label={`Find a keyword on ${facetLabelPlural(kind).toLowerCase()}`}
                    value={search}
                    onChange={setSearch}
                />
            )}

            <Group gap={6}>
                {shown.map((keyword) => (
                    <TriChip
                        key={keyword.tagId}
                        // The library may have a keyword of the same name as one of yours.
                        name={keyword.private ? `${keyword.name} · yours` : keyword.name}
                        count={keyword.uses}
                        state={pickState(picks, keyword.tagId)}
                        onCycle={() => onChange(cyclePick(picks, keyword.tagId))}
                        or={picks.match === "any" && picks.with.indexOf(keyword.tagId) > 0}
                        touch={touch}
                    />
                ))}
                {unknown.map((id) => (
                    <TriChip
                        key={id}
                        name="An unavailable keyword"
                        state={pickState(picks, id)}
                        onCycle={() =>
                            onChange({
                                ...picks,
                                with: picks.with.filter((other) => other !== id),
                                without: picks.without.filter((other) => other !== id),
                            })
                        }
                        touch={touch}
                    />
                ))}
                {shown.length === 0 && unknown.length === 0 && (
                    <Text size="xs" c="dimmed">
                        No keyword by that name.
                    </Text>
                )}
            </Group>

            {/* "One" is the point: both keywords on the same performer, not one each on two. */}
            {picks.with.length >= 2 && (
                <Group gap={6} align="center" wrap="nowrap">
                    <Text size="xs" c="dimmed">
                        One {one.toLowerCase()} with
                    </Text>
                    <SegmentedControl
                        size="xs"
                        color="brass"
                        value={picks.match}
                        onChange={(match) =>
                            onChange({ ...picks, match: match === "any" ? "any" : "all" })
                        }
                        data={[
                            { value: "all", label: "all of these" },
                            { value: "any", label: "any of these" },
                        ]}
                        styles={touch ? TOUCH_SEGMENTS : undefined}
                        aria-label={`Match all or any of the keywords on one ${one.toLowerCase()}`}
                    />
                </Group>
            )}
        </Stack>
    );
};
