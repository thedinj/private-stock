"use client";

import { useEffect, useState } from "react";
import {
    ActionIcon,
    Alert,
    Button,
    Checkbox,
    Group,
    Menu,
    Modal,
    Select,
    Stack,
    Switch,
    TagsInput,
    Text,
    TextInput,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";

import {
    isMysteryLabel,
    TAG_LINKS_MAX,
    tagKinds,
    tagLinkSchema,
    tagLinksShown,
    describedKinds,
    normalizeName,
    typedAlias,
    type Tag,
    type TagMovePreview,
    type TagScope,
} from "@private-stock/core";

import { SwapGlyph } from "@/components/media/Glyph";
import touch from "@/components/touchTargets.module.scss";
import reviewClasses from "@/components/review/Review.module.scss";
import { ApiError } from "@/lib/api/client";
import { facetLabel, facetLabelPlural } from "@/lib/facetLabels";
import { aliasWords } from "@/lib/matchedAlias";
import {
    useDeleteTag,
    useMergeTags,
    useSetTagScope,
    useTagMovePreview,
    useTagSearch,
    useUpdateTag,
    useVocabulary,
} from "@/lib/api/tags";

/**
 * Changing a tag: the edit form, and the merge, delete and publish dialogues (§6).
 *
 * Apart from what opens them, because two things do: a row's own actions (`TagRowActions`) and
 * the edit panel on the tag's page (`TagEditPanel`).
 *
 * Every action here changes what items already say, and the house style is to state the
 * consequence rather than ask "are you sure" (`TrashConfirm`, `LibraryDialogs`). So each
 * dialogue names the number it will affect before the button is pressed -- the count is already
 * in the row, and quoting it is the difference between a warning and a shrug.
 */

interface TagChangeProps {
    tag: Tag;
    scope: TagScope;
    onClose: () => void;
    onDone: (message: string) => void;
}

interface TagDialogProps extends TagChangeProps {
    opened: boolean;
}

interface TagGoneProps extends TagDialogProps {
    /**
     * After a delete, a merge or a publish onto a taken name, when the tag this was opened on no
     * longer exists. `into` is the tag it joined, where that is known.
     */
    onGone?: (into?: string) => void;
}

const FACETS = tagKinds.map((kind) => ({ value: kind, label: facetLabel(kind) }));

const items = (count: number): string => `${count} item${count === 1 ? "" : "s"}`;

/** "340 items", and for a keyword " and 12 performers" beside them (§6). */
const carriers = (tag: Tag): string =>
    [
        items(tag.mediaCount ?? 0),
        ...describedKinds.flatMap((kind) => {
            const count = tag.describes?.[kind] ?? 0;

            return count === 0
                ? []
                : [
                      `${count} ${(count === 1 ? facetLabel(kind) : facetLabelPlural(kind)).toLowerCase()}`,
                  ];
        }),
    ].join(" and ");

/** Links as they will be stored, one of each; what is not an address stays as typed, to be fixed. */
const tidyLinks = (typed: string[]): string[] => [
    ...new Set(typed.map((link) => tagLinkSchema.safeParse(link).data ?? link)),
];

/** The server's own words: it knows why an action was refused, and the reason is the point. */
const reason = (error: unknown): string | null =>
    error instanceof ApiError ? error.message : error ? "Something went wrong" : null;

interface TagEditFormProps extends TagChangeProps {
    /** Told whether anything here is unsaved, so whatever holds the form can ask before closing. */
    onDirty: (dirty: boolean) => void;
    /** Start in the name, ready to type over. */
    focusName?: boolean;
}

/**
 * Name, aliases, links and facet. Mounted while it is open, so it starts from the tag as it is now, not
 * as the form was last left: the server rewrites the alias set on a swap -- the new name leaves
 * it, the old one joins.
 */
export const TagEditForm: React.FC<TagEditFormProps> = ({
    tag,
    scope,
    onClose,
    onDone,
    onDirty,
    focusName = true,
}) => {
    const [name, setName] = useState(tag.name);
    /** The name in the box before any typing: the tag's own, or the alias last swapped in. */
    const [chosen, setChosen] = useState(tag.name);
    const [kind, setKind] = useState(tag.kind);
    const [aliases, setAliases] = useState<string[]>(tag.aliases ?? []);
    const [links, setLinks] = useState<string[]>(() =>
        tagLinksShown(tag.links ?? []).map(({ url }) => url)
    );
    /** Typed in a box of several and not entered yet: as easily lost as the rest. */
    const [typingAlias, setTypingAlias] = useState("");
    const [typingLink, setTypingLink] = useState("");
    const badLink = links.find((link) => !tagLinkSchema.safeParse(link).success);
    /**
     * On to begin with, as in a merge: a rename that forgets the old name loses it for good, and
     * a misspelling not worth keeping is one press to drop (§5b "Aliases").
     */
    const [keepOldName, setKeepOldName] = useState(true);
    /** Whether the name is only a label: a library performer's question (§6 "Mystery performers"). */
    const [unnamed, setUnnamed] = useState(tag.unnamed === true);
    const labelled = scope === "public" && kind === "performer" && unnamed;
    const now = JSON.stringify([name.trim(), kind, aliases, links, unnamed]);
    /** As the form opened, not the tag as it is now: a refetch behind the form is not an edit. */
    const [atFirst] = useState(now);
    const dirty = now !== atFirst || typingAlias.trim() !== "" || typingLink.trim() !== "";

    useEffect(() => {
        onDirty(dirty);

        return () => onDirty(false);
    }, [dirty, onDirty]);

    const needsName = tag.unnamed === true && !labelled && isMysteryLabel(name);
    const count = tag.mediaCount ?? 0;
    const renamed = name.trim() !== tag.name;
    /**
     * Whether there is an old name to keep. Not when only its capitals or punctuation changed,
     * which is the same name to everything that looks one up; and not beside a label, since
     * somebody with another name is not a mystery.
     */
    const leavesName = !tag.unnamed && !labelled && normalizeName(name) !== normalizeName(chosen);
    const keeps = leavesName && keepOldName;
    /** A mystery's label has no other names to trade with. */
    const swaps = !tag.unnamed && !labelled && aliases.length > 0;
    /** Trades places with an alias. Unsaved typing goes; no name does. */
    const swap = (alias: string) => {
        setAliases(aliases.map((other) => (other === alias ? chosen : other)));
        setName(alias);
        setChosen(alias);
        setKeepOldName(true);
    };

    const rename = useUpdateTag((saved) => {
        onClose();
        // The facet is named when it changed, because the row leaves this table's filter the
        // moment it moves and the message is the only trace of where it went.
        const where = saved.kind !== tag.kind ? ` in ${facetLabel(saved.kind)}` : "";

        onDone(renamed ? `Renamed to ${saved.name}${where}` : `Saved ${saved.name}${where}`);
    });

    return (
        <Stack gap="md">
            <Text size="sm">
                A new name shows on every item carrying it — {items(count)}. Nothing is added or
                removed.
            </Text>

            <TextInput
                label={labelled ? "Label" : "Name"}
                value={name}
                maxLength={200}
                error={needsName && "Type their real name"}
                data-autofocus={focusName || undefined}
                onChange={(event) => setName(event.currentTarget.value)}
                rightSectionWidth={swaps ? 44 : undefined}
                rightSection={
                    swaps && (
                        <Menu position="bottom-end">
                            <Menu.Target>
                                <ActionIcon
                                    className={touch.icon}
                                    variant="subtle"
                                    aria-label="Use another name"
                                    title="Use another name"
                                >
                                    <SwapGlyph size={18} />
                                </ActionIcon>
                            </Menu.Target>
                            <Menu.Dropdown maw={320} mah={320} style={{ overflowY: "auto" }}>
                                <Menu.Label>Use another name</Menu.Label>
                                {aliases.map((alias) => (
                                    <Menu.Item
                                        key={alias}
                                        style={{ overflowWrap: "anywhere" }}
                                        onClick={() => swap(alias)}
                                    >
                                        {alias}
                                    </Menu.Item>
                                ))}
                            </Menu.Dropdown>
                        </Menu>
                    )
                }
            />

            {/* Only when there is an old name to keep: a swap has already put it among the
                aliases, so this comes back only if the name is then typed over. */}
            {leavesName && (
                <Checkbox
                    className={reviewClasses.tick}
                    label={`Keep "${chosen}" as an alias`}
                    checked={keepOldName}
                    onChange={(event) => setKeepOldName(event.currentTarget.checked)}
                />
            )}

            {/* Another name is a name: somebody with one is not a mystery. */}
            {!labelled && (
                <TagsInput
                    label="Also known as"
                    description={`Typing any of these, anywhere, uses ${name.trim() || tag.name}. Searches find it by them too.`}
                    placeholder="Add a name and press Enter"
                    value={aliases}
                    onChange={setAliases}
                    onSearchChange={setTypingAlias}
                    maxTags={50}
                    clearable
                />
            )}

            <TagsInput
                label="Links"
                description="A website, a profile, anything on the web. They open from the globe, above the searches."
                placeholder="Paste an address and press Enter"
                value={links}
                onChange={(typed) => setLinks(tidyLinks(typed))}
                onSearchChange={setTypingLink}
                // An address may hold a comma, and never a space.
                splitChars={[" "]}
                maxTags={TAG_LINKS_MAX}
                inputMode="url"
                autoCapitalize="none"
                spellCheck={false}
                error={badLink && `"${badLink}" is not a web address`}
                clearable
            />

            {/* Moving a facet is a rename of a different kind: a performer filed as a
                plain tag is a mistake people make constantly and could not fix.
                Public only -- a private tag has nowhere to move to (§6). */}
            {scope === "public" && (
                <Select
                    label="Facet"
                    data={FACETS}
                    value={kind}
                    onChange={(value) => setKind(value ?? tag.kind)}
                    allowDeselect={false}
                />
            )}

            {/* Last, because it is rarely wanted: most performers have a name. */}
            {scope === "public" && kind === "performer" && (
                <Switch
                    label="This isn’t their real name"
                    description="They are grouped by face, and nothing is matched against the label."
                    checked={unnamed}
                    onChange={(event) => setUnnamed(event.currentTarget.checked)}
                />
            )}

            {reason(rename.error) && (
                <Alert color="oxblood" variant="light">
                    {reason(rename.error)}
                </Alert>
            )}

            <Group justify="flex-end">
                <Button variant="default" onClick={onClose}>
                    Cancel
                </Button>
                <Button
                    loading={rename.isPending}
                    disabled={!name.trim() || needsName || badLink !== undefined}
                    onClick={() =>
                        rename.mutate({
                            id: tag.id,
                            name: name.trim(),
                            kind,
                            // An alias swapped in and then typed over was never the tag's name, so
                            // the server cannot know to keep it.
                            aliases: keeps && chosen !== tag.name ? [...aliases, chosen] : aliases,
                            links,
                            keepOldNameAsAlias: keeps && chosen === tag.name,
                            // Only when it changed: anything else leaves the mark alone.
                            unnamed: labelled === (tag.unnamed === true) ? undefined : labelled,
                        })
                    }
                >
                    Save
                </Button>
            </Group>
        </Stack>
    );
};

/**
 * Giving a mystery performer their name (§6 "Mystery performers"). The label goes, and matching
 * starts looking for the name. A name somebody already has is a merge, so it offers one.
 */
export const NameThemDialog: React.FC<
    Omit<TagDialogProps, "scope"> & {
        /** They were somebody already: this tag is gone, and that is the one they are now. */
        onMerged?: (tagId: string) => void;
    }
> = ({ tag, opened, onClose, onDone, onMerged }) => {
    const [name, setName] = useState("");
    const typed = name.trim();
    const [debounced] = useDebouncedValue(typed, 300);
    const found = useTagSearch("performer", debounced, opened && debounced !== "");
    const holder = found.data?.tags.find(
        (other) =>
            other.id !== tag.id &&
            [other.name, ...(other.aliases ?? [])].some(
                (known) => normalizeName(known) === normalizeName(typed)
            )
    );
    const holderAlias = holder ? typedAlias(typed, holder.name, holder.aliases ?? []) : null;
    const close = () => {
        setName("");
        onClose();
    };
    const save = useUpdateTag((saved) => {
        close();
        onDone(`${tag.name} is ${saved.name}`);
    });
    // Into the one with the name, which saved views and links already know.
    const merge = useMergeTags(() => {
        close();
        onDone(`${tag.name} is ${holder?.name ?? typed}`);
        if (holder) onMerged?.(holder.id);
    });
    const failure = reason(save.error) ?? reason(merge.error);

    return (
        <Modal opened={opened} onClose={close} title="Name them" centered>
            <form
                onSubmit={(event) => {
                    event.preventDefault();
                    if (typed && !holder) save.mutate({ id: tag.id, name: typed, unnamed: false });
                }}
            >
                <Stack gap="md">
                    <TextInput
                        label="Their name"
                        description={`Replaces “${tag.name}” on ${items(tag.mediaCount ?? 0)}.`}
                        value={name}
                        maxLength={200}
                        data-autofocus
                        onChange={(event) => setName(event.currentTarget.value)}
                    />
                    {holder && (
                        <Alert color="brass" variant="light">
                            {holder.name}
                            {holderAlias && ` (${aliasWords(holderAlias)})`} is already a{" "}
                            {facetLabel("performer").toLowerCase()}. If this is them, merge the two.
                            This cannot be undone.
                        </Alert>
                    )}
                    {failure && (
                        <Alert color="oxblood" variant="light">
                            {failure}
                        </Alert>
                    )}
                    <Group justify="flex-end">
                        <Button variant="default" onClick={close}>
                            Cancel
                        </Button>
                        {holder ? (
                            <Button
                                color="oxblood"
                                loading={merge.isPending}
                                onClick={() =>
                                    merge.mutate({
                                        id: tag.id,
                                        intoTagId: holder.id,
                                        keepAlias: false,
                                    })
                                }
                            >
                                Merge with {holder.name}
                            </Button>
                        ) : (
                            <Button type="submit" loading={save.isPending} disabled={!typed}>
                                Name them
                            </Button>
                        )}
                    </Group>
                </Stack>
            </form>
        </Modal>
    );
};

interface MergeTagDialogProps extends TagGoneProps {
    /**
     * The tag to start on, where whoever opened it already knows: One person, two tags (§5f)
     * opens it on the pair's other half. Read once, when the dialogue is mounted.
     */
    into?: { id: string; name: string; unnamed?: boolean };
}

export const MergeTagDialog: React.FC<MergeTagDialogProps> = ({
    tag,
    scope,
    opened,
    onClose,
    onDone,
    onGone,
    into,
}) => {
    const [target, setTarget] = useState<string | null>(into?.id ?? null);
    /**
     * On to begin with: a merge that forgets the folded name invites the duplicate straight
     * back, the next time somebody types it.
     */
    const [keepAlias, setKeepAlias] = useState(true);
    /**
     * What to fold this tag into, searched on the server.
     *
     * It used to be the rows of the vocabulary table that happened to be on screen, so a
     * duplicate could only be merged into a tag on the same page — and the commonest merge is
     * a stray spelling into the canonical name, which sort order puts nowhere near it. The
     * table's own endpoint already searches, pages and counts, so this is that hook with a
     * facet fixed rather than anything new.
     */
    const [search, setSearch] = useState(into?.name ?? "");
    const [debouncedSearch] = useDebouncedValue(search, 300);

    const targets = useVocabulary(
        {
            scope,
            kind: tag.kind,
            search: debouncedSearch || undefined,
            page: 0,
            pageSize: 50,
        },
        opened
    );

    const chosen = targets.data?.tags.find((other) => other.id === target);
    /** A label never outlives a name (§6 "Mystery performers"): the target takes this one. */
    const names =
        !tag.unnamed && (chosen?.unnamed ?? (into?.id === target && into?.unnamed)) === true;
    const count = tag.mediaCount ?? 0;
    const merge = useMergeTags((result) => {
        onClose();
        onDone(`Merged — ${items(result.affected)} moved`);
        onGone?.();
    });

    return (
        <Modal opened={opened} onClose={onClose} title="Merge tag" centered>
            <Stack gap="md">
                <Text size="sm">
                    The {items(count)} tagged <strong>{tag.name}</strong> will be tagged with the
                    tag you choose instead, and <strong>{tag.name}</strong> is deleted.
                </Text>

                <Alert variant="light" color="brass">
                    This cannot be undone.
                </Alert>

                <Select
                    label="Merge into"
                    placeholder="Choose a tag"
                    searchable
                    searchValue={search}
                    onSearchChange={setSearch}
                    /**
                     * The server already matched, on `nameNorm`. Filtering again in the
                     * browser would do it on `name` instead and quietly drop a hit that
                     * differed only by case or punctuation — which is precisely the kind
                     * of near-duplicate somebody opens this dialogue to fold away.
                     */
                    filter={({ options }) => options}
                    nothingFoundMessage={
                        targets.isLoading ? "Looking…" : "No other tag in this facet"
                    }
                    data={(targets.data?.tags ?? [])
                        // Same facet and same system, never itself: a merge across any of
                        // those is refused by the server, so offering it offers a failure.
                        .filter((other) => other.id !== tag.id)
                        .map((other) => ({
                            value: other.id,
                            label: `${other.name} (${other.mediaCount ?? 0})`,
                        }))}
                    // Found by an alias: say which, or the name looks unrelated to what was typed.
                    renderOption={({ option }) => {
                        const other = targets.data?.tags.find(({ id }) => id === option.value);
                        const alias = other && typedAlias(search, other.name, other.aliases ?? []);

                        return (
                            <Text size="sm">
                                {option.label}
                                {alias && (
                                    <Text span size="xs" c="dimmed">
                                        {` · ${aliasWords(alias)}`}
                                    </Text>
                                )}
                            </Text>
                        );
                    }}
                    value={target}
                    onChange={setTarget}
                    // Opened on a tag already chosen, the list would cover the alias box, and a
                    // click on the chosen name would quietly clear it.
                    allowDeselect={!into}
                    data-autofocus={into ? undefined : true}
                />

                {/* The folded tag's own aliases come along regardless; this is only about
                    its name. Untick it for a stray typo nobody should be able to type
                    their way back to. */}
                {names ? (
                    <Text size="sm">
                        The tag you chose has no name yet, so it becomes <strong>{tag.name}</strong>
                        .
                    </Text>
                ) : (
                    !tag.unnamed && (
                        <Checkbox
                            className={reviewClasses.tick}
                            label={`Keep "${tag.name}" as an alias`}
                            description={`Typing "${tag.name}" will then use the tag you chose, instead of creating it again.`}
                            checked={keepAlias}
                            onChange={(event) => setKeepAlias(event.currentTarget.checked)}
                        />
                    )
                )}

                {reason(merge.error) && (
                    <Alert color="oxblood" variant="light">
                        {reason(merge.error)}
                    </Alert>
                )}

                <Group justify="flex-end">
                    <Button variant="default" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        color="oxblood"
                        loading={merge.isPending}
                        disabled={!target}
                        onClick={() =>
                            target && merge.mutate({ id: tag.id, intoTagId: target, keepAlias })
                        }
                    >
                        Merge
                    </Button>
                </Group>
            </Stack>
        </Modal>
    );
};

export const DeleteTagDialog: React.FC<Omit<TagGoneProps, "scope">> = ({
    tag,
    opened,
    onClose,
    onDone,
    onGone,
}) => {
    const remove = useDeleteTag((result) => {
        onClose();
        onDone(`Deleted — removed from ${items(result.affected)}`);
        onGone?.();
    });

    return (
        <Modal opened={opened} onClose={onClose} title="Delete tag?" centered>
            <Stack gap="md">
                <Text size="sm">
                    <strong>{tag.name}</strong> is removed from {carriers(tag)}.
                </Text>

                {/* Said plainly, because "delete" next to a count of items reads as though
                    it removes the items -- the same worry the Forget library dialog has. */}
                <Alert variant="light" color="brass">
                    The items themselves are untouched. Only the tag goes.
                </Alert>

                {reason(remove.error) && (
                    <Alert color="oxblood" variant="light">
                        {reason(remove.error)}
                    </Alert>
                )}

                <Group justify="flex-end">
                    <Button variant="default" onClick={onClose}>
                        Keep it
                    </Button>
                    <Button
                        color="oxblood"
                        loading={remove.isPending}
                        onClick={() => remove.mutate(tag.id)}
                    >
                        Delete
                    </Button>
                </Group>
            </Stack>
        </Modal>
    );
};

/** "3 items, 1 clip and 2 performers or sources", leaving out what is none. */
const usesInWords = ({ items: onItems, clips, describes }: TagMovePreview["others"]): string => {
    const parts = [
        onItems > 0 && items(onItems),
        clips > 0 && `${clips} clip${clips === 1 ? "" : "s"}`,
        describes > 0 && `${describes} performer${describes === 1 ? " or source" : "s or sources"}`,
    ].filter((part) => part !== false);
    const last = parts.pop() ?? "";

    return parts.length > 0 ? `${parts.join(", ")} and ${last}` : last;
};

/**
 * Publishing a private keyword, or making a shared one private again (§6).
 *
 * The second is its coiner's, and only while nobody else has used it. Where somebody has, the
 * dialogue says how much rather than the menu leaving it out: the person who published it would
 * otherwise look for a way back and find none. Numbers only, never whose.
 */
export const PublishTagDialog: React.FC<TagGoneProps> = ({
    tag,
    scope,
    opened,
    onClose,
    onDone,
    onGone,
}) => {
    const publishing = scope === "private";
    const preview = useTagMovePreview(tag.id, scope, opened);
    const setScope = useSetTagScope((result) => {
        onClose();

        // Said rather than done quietly: an alias the destination already gives to another tag
        // cannot come along, and somebody who relied on it should hear that it is gone.
        const dropped = result.aliasesDropped
            ? ` — ${result.aliasesDropped} alias${result.aliasesDropped === 1 ? " was" : "es were"} already in use there and stayed behind`
            : "";

        onDone(
            publishing
                ? `Published — ${items(result.affected)} are now public${dropped}`
                : `Made private — ${items(result.affected)}${dropped}`
        );

        if (result.foldedInto) onGone?.(result.foldedInto);
    });
    const others = preview.data?.others;
    const blocked = others !== undefined && others.items + others.clips + others.describes > 0;
    const joins = preview.data?.joins;
    const failure = reason(setScope.error) ?? reason(preview.error);

    return (
        <Modal
            opened={opened}
            onClose={onClose}
            title={
                publishing ? "Publish tag?" : blocked ? "This one stays shared" : "Make private?"
            }
            centered
        >
            <Stack gap="md" style={{ overflowWrap: "anywhere" }}>
                {publishing ? (
                    <>
                        <Text size="sm">
                            Everyone will see <strong>{tag.name}</strong> and the {carriers(tag)}{" "}
                            you have put it on.
                        </Text>
                        <Alert variant="light" color="brass">
                            Public tags are searchable by everybody, so those items become findable
                            by this name.
                        </Alert>
                    </>
                ) : !preview.data ? (
                    // Not what it would do until it is known that it can.
                    !failure && <Text size="sm">Checking whether anybody else has used it…</Text>
                ) : blocked ? (
                    <Text size="sm">
                        Other people have used <strong>{tag.name}</strong> on {usesInWords(others)},
                        so it can no longer be made private.
                    </Text>
                ) : (
                    <Text size="sm">
                        Only you will see <strong>{tag.name}</strong>, on the {carriers(tag)} you
                        have put it on. Nobody else will find them by this name.
                    </Text>
                )}

                {joins && !blocked && (
                    <Alert variant="light" color="brass">
                        {publishing
                            ? `“${joins}” is already shared, so yours joins it. That cannot be undone.`
                            : `You already have a private “${joins}”, so this joins it. That cannot be undone.`}
                    </Alert>
                )}

                {!publishing && !blocked && others !== undefined && others.hearts > 0 && (
                    <Alert variant="light" color="brass">
                        {others.hearts === 1
                            ? "One other person has it as a favourite, and will lose it."
                            : `${others.hearts} other people have it as a favourite, and will lose it.`}
                    </Alert>
                )}

                {failure && (
                    <Alert color="oxblood" variant="light">
                        {failure}
                    </Alert>
                )}

                <Group justify="flex-end">
                    <Button variant="default" onClick={onClose}>
                        {blocked ? "Close" : "Cancel"}
                    </Button>
                    {!blocked && (
                        <Button
                            // Not until the consequences above are in: they are what is agreed to.
                            loading={setScope.isPending || preview.isFetching}
                            disabled={!preview.data}
                            onClick={() =>
                                setScope.mutate({
                                    id: tag.id,
                                    scope: publishing ? "public" : "private",
                                })
                            }
                        >
                            {publishing ? "Publish" : "Make private"}
                        </Button>
                    )}
                </Group>
            </Stack>
        </Modal>
    );
};
