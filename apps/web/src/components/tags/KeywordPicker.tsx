"use client";

import { useState } from "react";
import { Box, Group, SegmentedControl, Stack, Text } from "@mantine/core";

import {
    normalizeName,
    tagKeywordAmountSchema,
    tagKeywordsOnSchema,
    typedAlias,
    type DescribedKind,
} from "@private-stock/core";

import { SectionHeading } from "@/components/library/SectionHeading";
import { TriChip } from "@/components/library/TriChip";
import { SearchInput } from "@/components/SearchInput";
import { useReachableKeywords } from "@/lib/api/tagKeywords";
import { facetLabel, facetLabelPlural } from "@/lib/facetLabels";
import { aliasWords } from "@/lib/matchedAlias";
import { cyclePick, pickState, type KeywordPicks } from "@/lib/keywordPicks";
import { KEYWORD_AMOUNT_LABELS, KEYWORDS_ON_LABELS, type TagBrowseView } from "@/lib/tagBrowseView";
import { TOUCH_SEGMENTS } from "@/lib/touchSegments";

/**
 * The Tags pages' Keywords section (§6 "Keywords, on them and on their videos"): performers, or
 * sources, by the keywords on them, on their items, or on either. **Look on** says which, as it
 * does in the library's panel, and **How much** asks for more than one item.
 *
 * Only keywords some performer has are offered, the widest first, and with none the section is
 * not there. The counts are of performers, never of items; there are none while How much is
 * asking for more, since they would be of any.
 */

/** Past this many, the rest are found by typing. */
const CHIPS_SHOWN = 12;

interface KeywordPickerProps {
    kind: DescribedKind;
    view: TagBrowseView;
    onChange: (patch: Partial<TagBrowseView>) => void;
    touch?: boolean;
}

export const KeywordPicker: React.FC<KeywordPickerProps> = ({
    kind,
    view,
    onChange,
    touch = false,
}) => {
    const { data } = useReachableKeywords(kind);
    const picks: KeywordPicks = {
        with: view.keywords,
        without: view.notKeywords,
        match: view.keywordMatch,
    };
    const { keywordsOn: on, keywordAmount: amount } = view;
    const pick = (next: KeywordPicks) =>
        onChange({
            keywords: next.with,
            notKeywords: next.without,
            keywordMatch: next.match,
        });
    const [search, setSearch] = useState("");
    const all = data?.keywords ?? [];
    const keywords = all
        .filter((keyword) => keyword[on] > 0 || pickState(picks, keyword.tagId) !== "off")
        .sort((a, b) => b[on] - a[on]);
    const known = new Set(all.map((keyword) => keyword.tagId));
    /** Picked, but gone or somebody else's: still drawn, so it can be taken off. */
    const unknown = data ? [...picks.with, ...picks.without].filter((id) => !known.has(id)) : [];

    if (all.length === 0 && unknown.length === 0) return null;

    const typed = normalizeName(search);
    const shown = keywords.filter((keyword, index) =>
        typed === ""
            ? index < CHIPS_SHOWN || pickState(picks, keyword.tagId) !== "off"
            : [keyword.name, ...keyword.aliases].some((name) => normalizeName(name).includes(typed))
    );
    const one = facetLabel(kind);
    const picked = picks.with.length + picks.without.length;
    const segments = touch ? TOUCH_SEGMENTS : undefined;

    return (
        <Stack gap={6}>
            <SectionHeading label={facetLabelPlural("tag")} count={picked} />

            <Box>
                <Text size="xs" c="dimmed" mb={4}>
                    Look on
                </Text>
                <SegmentedControl
                    size="xs"
                    color="brass"
                    fullWidth
                    value={on}
                    onChange={(value) => onChange({ keywordsOn: tagKeywordsOnSchema.parse(value) })}
                    data={tagKeywordsOnSchema.options.map((value) => ({
                        value,
                        label: KEYWORDS_ON_LABELS[value],
                    }))}
                    styles={segments}
                    aria-label="Where the keywords are looked for"
                />
            </Box>

            {keywords.length > CHIPS_SHOWN && (
                <SearchInput
                    size={touch ? "md" : "xs"}
                    placeholder={`Find among ${keywords.length.toLocaleString()} keywords…`}
                    aria-label={`Find a keyword ${facetLabelPlural(kind).toLowerCase()} have`}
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
                        count={on === "them" || amount === "any" ? keyword[on] : undefined}
                        // Found by an alias: say which. Empty, and so nothing, otherwise.
                        note={aliasWords(typedAlias(search, keyword.name, keyword.aliases))}
                        state={pickState(picks, keyword.tagId)}
                        onCycle={() => pick(cyclePick(picks, keyword.tagId))}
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
                            pick({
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
                            pick({ ...picks, match: match === "any" ? "any" : "all" })
                        }
                        data={[
                            { value: "all", label: "all of these" },
                            { value: "any", label: "any of these" },
                        ]}
                        styles={segments}
                        aria-label={`Match all or any of the keywords on one ${one.toLowerCase()}`}
                    />
                </Group>
            )}

            {picked > 0 && on !== "them" && (
                <Box>
                    <Text size="xs" c="dimmed" mb={4}>
                        On how many of their videos
                    </Text>
                    <SegmentedControl
                        size="xs"
                        color="brass"
                        fullWidth
                        value={amount}
                        onChange={(value) =>
                            onChange({ keywordAmount: tagKeywordAmountSchema.parse(value) })
                        }
                        data={tagKeywordAmountSchema.options.map((value) => ({
                            value,
                            label: KEYWORD_AMOUNT_LABELS[value],
                        }))}
                        styles={segments}
                        aria-label="On how many of their videos the keywords must be"
                    />
                </Box>
            )}
        </Stack>
    );
};
