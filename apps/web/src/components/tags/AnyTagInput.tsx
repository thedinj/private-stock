"use client";

import { useEffect, useMemo, useState } from "react";
import { Combobox, Group, ScrollArea, Stack, Text, TextInput, useCombobox } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";

import { normalizeName, type Tag, type TagScope } from "@private-stock/core";

import { TAG_SEARCH_DEBOUNCE_MS, useTagSearchAll } from "@/lib/api/tags";
import { facetLabel, facetLabelPlural } from "@/lib/facetLabels";

import { AlreadyAdded } from "./AlreadyAdded";
import { TagKindGlyph } from "./TagKindGlyph";
import classes from "./TagNameInput.module.scss";

/**
 * One box for a tag of any kind (§14 "Hotkeys", `e`).
 *
 * For a name somebody knows but whose kind they would have to stop and think about: is it a
 * performer or a source, a keyword or a private one. What is typed is searched in every facet's
 * box at once, each answered by the server's rule exactly as that box would answer it
 * (`TagNameInput`), and the matches come back under the facet they are in.
 *
 * **The best match is the one Enter takes**, and only once the list is the answer to what is in
 * the box. While a newer answer is on its way the old list stays up but nothing in it is chosen,
 * so a fast Enter cannot add the match for a prefix of the name typed. **A new name is never
 * chosen for Enter**: with nothing matching, the first row would coin a performer, and a reflex
 * Enter on a typo must not do that -- coining is an arrow and Enter, or a click.
 *
 * **A new name is coined in a kind the person picks.** Nothing can tell from a name alone what it
 * is, so where nothing answers to it the list offers it once per kind, as `TagNameInput` offers
 * "Add …" in its own.
 *
 * **What the item already has is listed and says so** (`AlreadyAdded`). Left out, a name already
 * on it looked like one the library did not know.
 *
 * Close spellings (`near`) are shown only when no box has a real match: "did you mean" is for when
 * there is nothing better, not a second list under every answer.
 */

/** A tag of one kind, in one of the two systems. */
export interface AnyTagChoice {
    kind: string;
    scope: TagScope;
    name: string;
}

interface AnyTagInputProps {
    /** Already on the item, by `choiceKey`: marked in the matches. */
    present: ReadonlySet<string>;
    onChoose: (choice: AnyTagChoice) => void;
    /** Enter with nothing typed. */
    onEmptyEnter: () => void;
}

/** Each box, in the item page's order. */
const BOXES: readonly { kind: string; scope: TagScope }[] = [
    { kind: "performer", scope: "public" },
    { kind: "source", scope: "public" },
    { kind: "tag", scope: "public" },
    { kind: "tag", scope: "private" },
];

/** A box's heading, in the room's words. */
const boxTitle = (kind: string, scope: TagScope): string =>
    scope === "private"
        ? `Private ${facetLabelPlural(kind).toLowerCase()}`
        : facetLabelPlural(kind);

/** A name in a box, normalised: two spellings of one tag are one key. */
export const choiceKey = (kind: string, scope: TagScope, name: string): string =>
    `${kind}\u0000${scope}\u0000${normalizeName(name)}`;

const encode = (choice: AnyTagChoice): string => JSON.stringify(choice);
const decode = (value: string): AnyTagChoice => JSON.parse(value) as AnyTagChoice;

/** Whether a tag answers to a name: by its own, or by an alias. */
const answersTo = (tag: Tag, typed: string): boolean =>
    [tag.name, ...(tag.aliases ?? [])].some((name) => normalizeName(name) === typed);

export const AnyTagInput: React.FC<AnyTagInputProps> = ({ present, onChoose, onEmptyEnter }) => {
    const combobox = useCombobox();
    const [search, setSearch] = useState("");
    const typed = search.trim();
    const [debounced] = useDebouncedValue(typed, TAG_SEARCH_DEBOUNCE_MS);
    const { data, isPlaceholderData } = useTagSearchAll(debounced, true);

    /** The list is the answer to what is in the box, not to a prefix of it. */
    const fresh = typed !== "" && debounced === typed && Boolean(data) && !isPlaceholderData;

    const groups = useMemo(() => {
        if (typed === "" || !data) return [];

        const real = data.groups.some((group) => !group.near && group.tags.length > 0);

        return data.groups
            .filter((group) => group.tags.length > 0 && (!group.near || !real))
            .map((group) => ({
                title: group.near
                    ? `${boxTitle(group.kind, group.scope)}, spelled like it`
                    : boxTitle(group.kind, group.scope),
                kind: group.kind,
                scope: group.scope,
                tags: group.tags,
            }));
    }, [data, typed]);

    /** "New …" once per kind, where nothing in any box already answers to the name. */
    const coined = useMemo(() => {
        const norm = normalizeName(debounced);

        if (norm === "" || !data) return [];

        const known = data.groups.some(
            (group) => !group.near && group.tags.some((tag) => answersTo(tag, norm))
        );

        return known ? [] : BOXES;
    }, [data, debounced]);

    const signature = `${debounced}|${groups.map((group) => group.tags.length).join(",")}|${coined.length}`;

    useEffect(() => {
        if (fresh && groups.length > 0) combobox.selectFirstOption();
        else combobox.resetSelectedOption();
        // Moves the choice when the list does, and not on every render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fresh, signature]);

    const picture = (kind: string, url: string | null | undefined) =>
        url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
                src={url}
                alt=""
                className={classes.picture}
                data-portrait={kind === "performer" || undefined}
                loading="lazy"
                decoding="async"
            />
        ) : (
            <span
                className={`${classes.picture} ${classes.placeholder}`}
                data-portrait={kind === "performer" || undefined}
            >
                <TagKindGlyph kind={kind} />
            </span>
        );

    const empty = groups.length === 0 && coined.length === 0;

    return (
        <Combobox
            store={combobox}
            // The input's width, and always below it. Sized to its rows, the list ran past a
            // phone's screen; allowed to flip, it could open over the dialogue's own close button.
            width="target"
            position="bottom"
            middlewares={{ flip: false, shift: false }}
            onOptionSubmit={(value) => {
                onChoose(decode(value));
                combobox.closeDropdown();
            }}
        >
            <Combobox.Target>
                <TextInput
                    data-autofocus
                    placeholder="A performer, a source, a keyword…"
                    value={search}
                    onChange={(event) => {
                        setSearch(event.currentTarget.value);
                        combobox.openDropdown();
                    }}
                    onFocus={() => combobox.openDropdown()}
                    onKeyDown={(event) => {
                        if (event.key === "Enter" && typed === "") {
                            event.preventDefault();
                            onEmptyEnter();
                        }
                    }}
                />
            </Combobox.Target>

            <Combobox.Dropdown hidden={empty}>
                <Combobox.Options>
                    <ScrollArea.Autosize
                        mah={420}
                        type="scroll"
                        scrollbars="y"
                        // Held to the dropdown's width, as `TagNameInput`'s list is: see `.suggestions`.
                        className={classes.suggestions}
                    >
                        {groups.map((group) => {
                            const withPictures =
                                group.kind === "performer" || group.tags.some((tag) => tag.picture);
                            const isOn = (tag: Tag) =>
                                present.has(choiceKey(group.kind, group.scope, tag.name));

                            return (
                                <Combobox.Group
                                    key={`${group.kind}:${group.scope}`}
                                    label={group.title}
                                >
                                    {group.tags.map((tag) => (
                                        <Combobox.Option
                                            key={tag.id}
                                            value={encode({
                                                kind: group.kind,
                                                scope: group.scope,
                                                name: tag.name,
                                            })}
                                        >
                                            <Group gap="sm" wrap="nowrap" miw={0}>
                                                {withPictures &&
                                                    picture(group.kind, tag.picture?.smallUrl)}
                                                <Stack gap={0} miw={0} style={{ flex: 1 }}>
                                                    <Text
                                                        size="sm"
                                                        truncate
                                                        c={isOn(tag) ? "dimmed" : undefined}
                                                    >
                                                        {tag.name}
                                                    </Text>
                                                    {(tag.aliases ?? []).length > 0 && (
                                                        <Text size="xs" c="dimmed">
                                                            aka {tag.aliases?.join(", ")}
                                                        </Text>
                                                    )}
                                                </Stack>
                                                {isOn(tag) ? (
                                                    <AlreadyAdded />
                                                ) : (
                                                    <Text
                                                        size="xs"
                                                        c="dimmed"
                                                        style={{ flex: "none" }}
                                                    >
                                                        {(tag.mediaCount ?? 0).toLocaleString()}
                                                    </Text>
                                                )}
                                            </Group>
                                        </Combobox.Option>
                                    ))}
                                </Combobox.Group>
                            );
                        })}

                        {coined.length > 0 && (
                            <Combobox.Group label="New">
                                {coined.map(({ kind, scope }) => (
                                    <Combobox.Option
                                        key={`${kind}:${scope}`}
                                        value={encode({ kind, scope, name: debounced })}
                                    >
                                        <Group gap="sm" wrap="nowrap" miw={0}>
                                            <TagKindGlyph kind={kind} />
                                            <Text size="sm" truncate miw={0} style={{ flex: 1 }}>
                                                Add “{debounced}” as{" "}
                                                {scope === "private" ? "a private " : "a "}
                                                {facetLabel(kind).toLowerCase()}
                                            </Text>
                                        </Group>
                                    </Combobox.Option>
                                ))}
                            </Combobox.Group>
                        )}
                    </ScrollArea.Autosize>
                </Combobox.Options>
            </Combobox.Dropdown>
        </Combobox>
    );
};
