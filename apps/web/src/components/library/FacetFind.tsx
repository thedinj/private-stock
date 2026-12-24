"use client";

import { useEffect, useMemo, useState } from "react";
import { Combobox, Group, ScrollArea, Text, useCombobox } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { normalizeName, typedAlias, type FacetsResponse } from "@private-stock/core";

import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import type { KeywordOnCarriers } from "@/lib/keywordChips";
import { aliasWords } from "@/lib/matchedAlias";
import type { LibraryView } from "@/lib/libraryQuery";
import { chipState } from "@/lib/tagLogic";
import { SearchInput } from "@/components/SearchInput";

/**
 * A box for finding one value of a facet by name, at the top of its section (§14e "Which chips a
 * facet shows").
 *
 * The section's chips are a guess at what somebody wants -- their picks, their favourites, the
 * most used -- and with a few hundred performers the one they are after is usually not among
 * them. This reaches every value the facet has: it asks the *server*, which searches the whole
 * vocabulary by name and alias, so nobody has to scroll a list to find a name they already know.
 * Choosing one sets it as a chip, "with", where the ordinary cycle takes over.
 *
 * It replaced "show all", a modal of every value with its own search box. Finding a name was the
 * one job that list was opened for, and it took three steps -- open, type, click -- where this
 * takes two, without leaving the panel.
 */

interface FacetFindProps {
    kind: string;
    /** The facet's plural label, as the section heading says it. */
    label: string;
    /** How many values the facet has, across both systems: the placeholder says it. */
    total: number;
    /** The panel's tag selection, as `facetParams` serialises it. */
    filterParams: string;
    view: LibraryView;
    onPick: (tagId: string) => void;
    /** Values the facet does not list itself: keywords on performers and sources (§14e "Look on"). */
    also?: readonly KeywordOnCarriers[];
    /** Offer only those: the facet's own are on items, which are not being looked at. */
    onlyAlso?: boolean;
}

/** Most rows the list draws. A name narrows to a few; one letter could match hundreds. */
const MAX_ROWS = 50;

/**
 * Debounced, because every distinct value is a request and a cache entry: 250ms makes typing a
 * name one query rather than eleven, and is short enough that the list follows the box.
 */
const DEBOUNCE_MS = 250;

export const FacetFind: React.FC<FacetFindProps> = ({
    kind,
    label,
    total,
    filterParams,
    view,
    onPick,
    also,
    onlyAlso = false,
}) => {
    const combobox = useCombobox();
    const [search, setSearch] = useState("");
    const typed = search.trim();
    const [debounced] = useDebouncedValue(typed, DEBOUNCE_MS);

    const params = `${filterParams ? `${filterParams}&` : ""}expand=${encodeURIComponent(
        kind
    )}&find=${encodeURIComponent(debounced)}`;

    const { data, isPlaceholderData } = useQuery({
        queryKey: queryKeys.media.facetsFor(params),
        queryFn: () => api<FacetsResponse>(`/api/media/facets?${params}`),
        // Only once the box has settled on what is typed: just after a pick empties it, the
        // debounced value still holds the old name, under a selection that has changed.
        enabled: debounced !== "" && debounced === typed,
        staleTime: 30_000,
        // The last list stays up while the next is asked for, rather than blinking shut.
        placeholderData: keepPreviousData,
    });

    /** Both systems' matches, the library's first, as the section draws its boxes. */
    const matches = useMemo(() => {
        if (typed === "") return [];

        const notes = new Map((also ?? []).map(({ tagId, note }) => [tagId, note]));
        const listed = (data?.facets ?? [])
            .filter((facet) => facet.kind === kind)
            .sort((a, b) => Number(a.scope === "private") - Number(b.scope === "private"))
            .flatMap((facet) =>
                facet.values.map((value) => ({
                    tagId: value.tagId,
                    name: value.name,
                    alias: typedAlias(typed, value.name, value.aliases ?? []),
                    private: facet.scope === "private",
                    figures: [
                        ...(onlyAlso ? [] : [value.uses.toLocaleString()]),
                        ...(notes.has(value.tagId) ? [notes.get(value.tagId)] : []),
                    ].join(" · "),
                }))
            )
            .filter(({ tagId }) => !onlyAlso || notes.has(tagId));
        const known = new Set(listed.map(({ tagId }) => tagId));
        const wanted = normalizeName(typed);

        return [
            ...listed,
            ...(also ?? [])
                .filter(
                    ({ tagId, name, aliases }) =>
                        !known.has(tagId) &&
                        [name, ...aliases].some((each) => normalizeName(each).includes(wanted))
                )
                .map(({ tagId, name, aliases, note, private: own }) => ({
                    tagId,
                    name,
                    alias: typedAlias(typed, name, aliases),
                    private: own,
                    figures: note,
                })),
        ].slice(0, MAX_ROWS);
    }, [also, data, kind, onlyAlso, typed]);

    /** The list is the answer to what is in the box, not to a prefix of it. */
    const fresh = typed !== "" && debounced === typed && Boolean(data) && !isPlaceholderData;

    useEffect(() => {
        // Enter takes the best match, but only once the list answers what was typed -- a fast
        // Enter must not pick the match for half a name.
        if (fresh && matches.length > 0) combobox.selectFirstOption();
        else combobox.resetSelectedOption();
        // Moves the choice when the list does, and not on every render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fresh, matches.length, debounced]);

    const noun = label.toLowerCase();

    return (
        <Combobox
            store={combobox}
            width="target"
            position="bottom"
            middlewares={{ flip: false, shift: false }}
            onOptionSubmit={(tagId) => {
                onPick(tagId);
                setSearch("");
                combobox.closeDropdown();
            }}
        >
            <Combobox.Target>
                <SearchInput
                    size="xs"
                    placeholder={`Find among ${total.toLocaleString()} ${noun}…`}
                    aria-label={`Find ${noun} by name`}
                    value={search}
                    onChange={(value) => {
                        setSearch(value);
                        if (value.trim() === "") combobox.closeDropdown();
                        else combobox.openDropdown();
                    }}
                    onFocus={() => typed !== "" && combobox.openDropdown()}
                    onBlur={() => combobox.closeDropdown()}
                    clearLabel={`Clear the ${noun} search`}
                />
            </Combobox.Target>

            <Combobox.Dropdown hidden={typed === ""}>
                <Combobox.Options>
                    <ScrollArea.Autosize mah={300} type="scroll" scrollbars="y">
                        {matches.map((value) => {
                            const state = chipState(view, value.tagId);

                            return (
                                <Combobox.Option key={value.tagId} value={value.tagId}>
                                    <Group gap="xs" wrap="nowrap" miw={0}>
                                        <Text
                                            size="sm"
                                            truncate
                                            miw={0}
                                            style={{ flex: 1 }}
                                            td={state === "without" ? "line-through" : undefined}
                                        >
                                            {value.name}
                                            {value.alias && (
                                                <Text span size="xs" c="dimmed">
                                                    {` · ${aliasWords(value.alias)}`}
                                                </Text>
                                            )}
                                        </Text>
                                        {value.private && (
                                            <Text size="xs" c="dimmed" style={{ flex: "none" }}>
                                                private
                                            </Text>
                                        )}
                                        <Text size="xs" c="dimmed" style={{ flex: "none" }}>
                                            {state === "off"
                                                ? value.figures
                                                : state === "with"
                                                  ? "picked"
                                                  : "left out"}
                                        </Text>
                                    </Group>
                                </Combobox.Option>
                            );
                        })}

                        {matches.length === 0 && (
                            <Combobox.Empty>
                                {fresh ? `No ${noun} match “${typed}”.` : "Looking…"}
                            </Combobox.Empty>
                        )}
                    </ScrollArea.Autosize>
                </Combobox.Options>
            </Combobox.Dropdown>
        </Combobox>
    );
};
