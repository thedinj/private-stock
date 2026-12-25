"use client";

import { useEffect, useMemo, useState } from "react";
import { Combobox, Group, ScrollArea, Stack, Text, TextInput, useCombobox } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";

import { normalizeName, tagKinds, type ShownTagPicture, type Tag } from "@private-stock/core";

import { TAG_SEARCH_DEBOUNCE_MS, useTagSearchAll } from "@/lib/api/tags";
import { facetLabel, facetLabelPlural } from "@/lib/facetLabels";
import { answersTo, oneOfEachName } from "@/lib/typedNames";

import { AlreadyAdded } from "./AlreadyAdded";
import { SharedMark } from "./SharedMark";
import { TagKindGlyph } from "./TagKindGlyph";
import { TagPictureArt } from "./TagPictureArt";
import classes from "./TagNameInput.module.scss";

/**
 * One box for a tag of any kind (§14 "Hotkeys", `e`).
 *
 * For a name somebody knows but whose kind they would have to stop and think about: is it a
 * performer, a source or a keyword. What is typed is searched in every facet's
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

/** A tag of one kind, by name: which keyword that is, yours or the library's, is the server's (§6). */
export interface AnyTagChoice {
    kind: string;
    name: string;
}

interface AnyTagInputProps {
    /** Already on the item, by `choiceKey`: marked in the matches. */
    present: ReadonlySet<string>;
    onChoose: (choice: AnyTagChoice) => void;
    /** Enter with nothing typed. */
    onEmptyEnter: () => void;
}

/** A name in a box, normalised: two spellings of one tag are one key. */
export const choiceKey = (kind: string, name: string): string =>
    `${kind}\u0000${normalizeName(name)}`;

const encode = (choice: AnyTagChoice): string => JSON.stringify(choice);
const decode = (value: string): AnyTagChoice => JSON.parse(value) as AnyTagChoice;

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

        const known = data.groups.some(
            (group) =>
                !group.near && group.tags.some((tag) => answersTo(tag, normalizeName(debounced)))
        );
        // One person by another spelling (§5f "Names alike"), before a second tag is coined: after
        // real matches, and ahead of close spellings.
        const alike = data.groups
            .filter((group) => group.alike.length > 0 && !known)
            .map((group) => ({
                title: `${facetLabelPlural(group.kind)}, looks like the same name`,
                kind: group.kind,
                tags: group.alike,
            }));
        const matches = data.groups
            .filter((group) => group.tags.length > 0 && (!group.near || !real))
            .map((group) => ({
                title: group.near
                    ? `${facetLabelPlural(group.kind)}, spelled like it`
                    : facetLabelPlural(group.kind),
                kind: group.kind,
                tags: oneOfEachName(group.tags),
            }));

        return real ? [...matches, ...alike] : [...alike, ...matches];
    }, [data, typed, debounced]);

    /** "New …" once per kind, where nothing in any box already answers to the name. */
    const coined = useMemo(() => {
        const norm = normalizeName(debounced);

        if (norm === "" || !data) return [];

        const known = data.groups.some(
            (group) => !group.near && group.tags.some((tag) => answersTo(tag, norm))
        );

        return known ? [] : tagKinds;
    }, [data, debounced]);

    const signature = `${debounced}|${groups.map((group) => group.tags.length).join(",")}|${coined.length}`;

    useEffect(() => {
        if (fresh && groups.length > 0) combobox.selectFirstOption();
        else combobox.resetSelectedOption();
        // Moves the choice when the list does, and not on every render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fresh, signature]);

    const picture = (kind: string, shown: ShownTagPicture | null | undefined) =>
        shown ? (
            <TagPictureArt
                picture={shown}
                size="small"
                className={classes.picture}
                portrait={kind === "performer"}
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
                            const isOn = (tag: Tag) => present.has(choiceKey(group.kind, tag.name));

                            return (
                                <Combobox.Group key={group.title} label={group.title}>
                                    {group.tags.map((tag) => (
                                        <Combobox.Option
                                            key={tag.id}
                                            value={encode({
                                                kind: group.kind,
                                                name: tag.name,
                                            })}
                                        >
                                            <Group gap="sm" wrap="nowrap" miw={0}>
                                                {withPictures && picture(group.kind, tag.picture)}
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
                                                <SharedMark
                                                    kind={group.kind}
                                                    isPrivate={tag.private}
                                                />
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
                                {coined.map((kind) => (
                                    <Combobox.Option
                                        key={kind}
                                        value={encode({ kind, name: debounced })}
                                    >
                                        <Group gap="sm" wrap="nowrap" miw={0}>
                                            <TagKindGlyph kind={kind} />
                                            <Text size="sm" truncate miw={0} style={{ flex: 1 }}>
                                                Add “{debounced}” as a{" "}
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
