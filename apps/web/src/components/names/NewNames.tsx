import { useState } from "react";
import Link from "next/link";
import {
    Alert,
    Anchor,
    Badge,
    Button,
    Checkbox,
    Group,
    SegmentedControl,
    Stack,
    Text,
    TextInput,
    UnstyledButton,
} from "@mantine/core";
import { useDebouncedValue, useMediaQuery } from "@mantine/hooks";

import type { NameProposal, NameProposalList } from "@private-stock/core";

import { plural } from "@/components/ocr/OcrMatchParts";
import { OcrThumb } from "@/components/ocr/OcrThumb";
import classes from "@/components/ocr/OcrReview.module.scss";
import reviewClasses from "@/components/review/Review.module.scss";
import { WebSearchButton } from "@/components/tags/WebSearch";
import {
    useAddNameProposal,
    useBringBackNameProposal,
    useDecideNameProposal,
    useNameProposals,
    useUndoNameProposal,
} from "@/lib/api/nameProposals";
import { TAG_SEARCH_DEBOUNCE_MS, useTagSearch } from "@/lib/api/tags";
import { handleHref } from "@/lib/libraryQuery";

/**
 * New names (§5d "New names"): handles read on screen -- `onlyfans.com/lunacorvid` -- that no
 * performer or source answers to yet, read on at least two items.
 *
 * Each row says where the name goes first -- a new performer, a new source, or one that exists,
 * defaulting to the performer most of its items already carry -- then its names: a primary, and
 * every other spelling as an alias, on unless turned off. Adding tags every item that shows it as
 * one batch and makes its strings rules. Every list can be left: Later and Skipped are brought
 * back, and Added is undone. Already tagged holds the undecided ones whose items all carry where
 * they would go: adding one gives an alias and tags nothing.
 */

const errorText = (error: unknown): string =>
    error instanceof Error ? error.message : "That change could not be saved.";

const dateOf = (at: string): string => new Date(`${at.replace(" ", "T")}Z`).toLocaleDateString();

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

const useButtonHeight = (): number => (useMediaQuery("(max-width: 48em)") ? 44 : 32);

type Target =
    | { kind: "performer" | "source" }
    | { tagId: string; name: string; tagKind: string; unnamed?: boolean };

const Thumb: React.FC<{ row: NameProposal }> = ({ row }) => {
    const isPhone = useMediaQuery("(max-width: 48em)");

    return row.sample ? (
        <OcrThumb
            mediaId={row.sample.mediaId}
            frame={row.sample.frame}
            coverUrl={row.sample.coverUrl}
            box={row.sample.box}
            atMs={row.sample.atMs}
            width={isPhone ? 280 : 120}
            label={row.handle}
        />
    ) : (
        <span />
    );
};

/**
 * Where a row's handle is, and two ways to look into it: the web, through the search sites the
 * tag page uses (§6), and the items themselves -- the library filtered to the items the row counts,
 * the handle's and its misreadings', which is what adding it would tag.
 *
 * The items open in this tab, and Back returns to the list. A new tab is a new session to the
 * cellar's gate (§21), which asks for the PIN again before the library shows (2026-12-17).
 */
const Seen: React.FC<{ row: NameProposal }> = ({ row }) => {
    const [searching, setSearching] = useState(false);

    return (
        <Group gap="xs" wrap="wrap">
            <Text size="sm" c="dimmed">
                {[...row.domains, plural(row.itemCount, "item", "items")].join(" · ")}
            </Text>
            {row.itemCount > 0 && (
                <Anchor component={Link} size="sm" href={handleHref(row.handle)}>
                    See the items
                </Anchor>
            )}
            <WebSearchButton
                subject={{
                    name: row.handle,
                    kind: "performer",
                    aliases: row.names.filter((name) => name !== row.handle),
                }}
                opened={searching}
                onChange={setSearching}
            />
        </Group>
    );
};

/** Search for a performer or source that exists, to add the name to. */
const ExistingPicker: React.FC<{ onPick: (target: Target) => void }> = ({ onPick }) => {
    const [typed, setTyped] = useState("");
    const [debounced] = useDebouncedValue(typed.trim(), TAG_SEARCH_DEBOUNCE_MS);
    const performers = useTagSearch("performer", "public", debounced, debounced.length >= 2);
    const sources = useTagSearch("source", "public", debounced, debounced.length >= 2);
    const found = [...(performers.data?.tags ?? []), ...(sources.data?.tags ?? [])].slice(0, 8);

    return (
        <Stack gap={4}>
            <TextInput
                size="sm"
                placeholder="Search performers and sources"
                value={typed}
                onChange={(event) => setTyped(event.currentTarget.value)}
                autoFocus
            />
            {found.map((tag) => (
                <UnstyledButton
                    key={tag.id}
                    className={classes.matchRow}
                    style={{ display: "block", padding: "6px 8px" }}
                    onClick={() =>
                        onPick({
                            tagId: tag.id,
                            name: tag.name,
                            tagKind: tag.kind,
                            unnamed: tag.unnamed,
                        })
                    }
                >
                    <Text size="sm">
                        {tag.name}{" "}
                        <Text span c="dimmed" size="xs">
                            {tag.kind}
                            {tag.mediaCount !== undefined
                                ? ` · ${plural(tag.mediaCount, "item", "items")}`
                                : ""}
                        </Text>
                    </Text>
                </UnstyledButton>
            ))}
        </Stack>
    );
};

/**
 * Where a row goes unless changed: the performer or source its items already carry, else the one
 * name it may be a misreading of -- a letter away, or cut short -- else a new performer.
 */
const initialTarget = (row: NameProposal): Target => {
    const to = row.likely ?? (row.near.length === 1 ? row.near[0] : null);

    return to
        ? {
              tagId: to.tagId,
              name: to.name,
              tagKind: to.kind,
              unnamed: "unnamed" in to ? to.unnamed : undefined,
          }
        : { kind: "performer" };
};

/**
 * The primary name to start from: an existing tag's own, or the handle's for a new one -- and for
 * a mystery performer (§6), whom the handle would name.
 */
const initialPrimary = (row: NameProposal, target: Target): string =>
    "tagId" in target && !target.unnamed ? target.name : (row.names[0] ?? row.handle);

/**
 * Going to a name the handle may be a misreading of tags its items and makes no alias: the
 * misreadings made aliases on the first evening tagged nothing and taught matching to find the
 * misreading everywhere (2026-12-17). An alias that is really theirs can still be turned on.
 */
const misreads = (row: NameProposal, target: Target): boolean =>
    "tagId" in target && row.near.some((name) => name.tagId === target.tagId);

/** A proposal nobody has decided about: where it goes, its names, and the three decisions. */
const WaitingRow: React.FC<{ row: NameProposal }> = ({ row }) => {
    const height = useButtonHeight();
    const add = useAddNameProposal();
    const decide = useDecideNameProposal();
    const [target, setTarget] = useState<Target>(() => initialTarget(row));
    const [picking, setPicking] = useState(false);
    const [primary, setPrimary] = useState(() => initialPrimary(row, initialTarget(row)));
    const [typedNames, setTypedNames] = useState<string[]>([]);
    const [off, setOff] = useState<Set<string>>(
        () => new Set(misreads(row, initialTarget(row)) ? row.names : [])
    );
    const [fixOff, setFixOff] = useState<Set<string>>(new Set());
    const [draft, setDraft] = useState("");
    const [laterNote, setLaterNote] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const existing = "tagId" in target ? target : null;
    const kindWord = existing ? existing.tagKind : (target as { kind: string }).kind;

    // Every name on offer but the primary: what was found, what was typed, and -- when the primary
    // renames an existing tag -- its current name, which the server keeps as an alias.
    const pool = [...row.names, ...typedNames];
    const aliases = pool.filter(
        (name, at) =>
            !same(name, primary) &&
            !(existing && same(name, existing.name)) &&
            pool.findIndex((other) => same(other, name)) === at
    );
    const chosen = aliases.filter((name) => !off.has(name));
    const renaming = existing !== null && !same(primary, existing.name);

    // A new name that is already somebody's: say so, and offer to add to them instead.
    const [debouncedPrimary] = useDebouncedValue(primary.trim(), TAG_SEARCH_DEBOUNCE_MS);
    const clashSearch = useTagSearch(kindWord, "public", debouncedPrimary, !existing);
    const clash = !existing
        ? clashSearch.data?.tags.find((tag) => same(tag.name, debouncedPrimary))
        : undefined;

    const busy = add.isPending || decide.isPending;
    // Going where every item is already: it gives names and tags nothing, so it does not say so.
    const tagsNone =
        existing !== null &&
        row.likely?.tagId === existing.tagId &&
        row.coTags[0]?.itemCount === row.itemCount;
    const tagging = tagsNone ? "" : `, tag ${row.itemCount}`;
    const label = !existing
        ? `Create ${kindWord} “${primary.trim()}”${tagging}`
        : renaming
          ? `${existing.unnamed ? "Name" : "Rename"} ${existing.name}${existing.unnamed ? "" : " to"} “${primary.trim()}”${tagging}`
          : chosen.length === 0
            ? tagsNone
                ? `Read it as ${existing.name}`
                : `Tag ${row.itemCount} ${existing.name}`
            : `Add ${plural(chosen.length, "alias", "aliases")} to ${existing.name}${tagging}`;
    const misread = existing !== null && misreads(row, existing);

    const onError = (cause: unknown) => setError(errorText(cause));

    const accept = () => {
        setError(null);
        add.mutate(
            {
                key: row.key,
                target: existing
                    ? { tagId: existing.tagId }
                    : (target as { kind: "performer" | "source" }),
                name: primary.trim(),
                aliases: chosen,
                misreadings: row.misreadings
                    .map((misread) => misread.text)
                    .filter((text) => !fixOff.has(text)),
                expectedCount: row.itemCount,
            },
            { onError }
        );
    };

    const pickExisting = (next: Target) => {
        setTarget(next);
        setPicking(false);
        setOff(new Set(misreads(row, next) ? row.names : []));

        if ("tagId" in next) {
            setPrimary(initialPrimary(row, next));
        }
    };

    const destinations: Array<{ value: string; label: string }> = [
        { value: "performer", label: "New performer" },
        { value: "source", label: "New source" },
        { value: "existing", label: "Existing…" },
    ];
    const coTag = row.coTags[0];

    return (
        <div className={classes.matchRow}>
            <Thumb row={row} />
            <Stack gap={8} className={reviewClasses.breakNames} style={{ minWidth: 0 }}>
                <div>
                    <Text fw={600}>{row.handle}</Text>
                    <Seen row={row} />
                    {coTag && (
                        <Group gap="xs" mt={4}>
                            <Text size="sm">
                                On {coTag.itemCount} of {row.itemCount} items already tagged{" "}
                                <b>{coTag.name}</b>
                            </Text>
                            {!(existing && existing.tagId === coTag.tagId) && (
                                <Button
                                    size="compact-xs"
                                    variant="default"
                                    onClick={() =>
                                        pickExisting({
                                            tagId: coTag.tagId,
                                            name: coTag.name,
                                            tagKind: coTag.kind,
                                            unnamed: coTag.unnamed,
                                        })
                                    }
                                >
                                    Add to them
                                </Button>
                            )}
                        </Group>
                    )}
                    {row.near.length > 0 && (
                        <Text size="sm" c="dimmed" mt={4}>
                            {row.near
                                .map((tag) => {
                                    const name = tag.matchedAlias
                                        ? `${tag.matchedAlias} (alias of ${tag.name})`
                                        : tag.name;

                                    return tag.how === "cut"
                                        ? `${name} cut short`
                                        : `one letter from ${name}`;
                                })
                                .join("; ")
                                .replace(/^./, (first) => first.toUpperCase())}
                            : a misreading of theirs, or a different name.
                        </Text>
                    )}
                </div>

                <Stack gap={4}>
                    <Text size="xs" c="dimmed" tt="uppercase">
                        Goes to
                    </Text>
                    <SegmentedControl
                        size="xs"
                        data={destinations}
                        value={existing || picking ? "existing" : (target as { kind: string }).kind}
                        onChange={(value) => {
                            if (value === "existing") {
                                setPicking(true);
                                return;
                            }

                            setPicking(false);
                            setTarget({ kind: value as "performer" | "source" });

                            if (existing && same(primary, existing.name)) {
                                setPrimary(row.names[0] ?? row.handle);
                            }
                        }}
                        style={{ alignSelf: "flex-start" }}
                    />
                    {picking && <ExistingPicker onPick={pickExisting} />}
                    {existing && !picking && (
                        <Text size="sm">
                            <b>{existing.name}</b>{" "}
                            <Text span c="dimmed" size="xs">
                                {existing.tagKind} ·{" "}
                                {misread
                                    ? "taken for a misreading of theirs: its items are tagged, and no name is added unless you turn one on below."
                                    : "keeps its tags, aliases and picture; the names below are added to it."}
                            </Text>
                        </Text>
                    )}
                </Stack>

                <Stack gap={4}>
                    <TextInput
                        size="sm"
                        label="Primary name"
                        value={primary}
                        onChange={(event) => setPrimary(event.currentTarget.value)}
                        description={
                            existing?.unnamed
                                ? `${existing.name} has no name yet. This becomes it.`
                                : existing
                                  ? `Type over it, or make another name primary, to rename ${existing.name}. Its current name stays as an alias.`
                                  : "Type over it to correct the name. What it said before stays below as an alias, on."
                        }
                        maw={420}
                    />
                    {clash && (
                        <Group gap="xs">
                            <Text size="sm" c="oxblood.4">
                                “{clash.name}” is already a {clash.kind}.
                            </Text>
                            <Button
                                size="compact-xs"
                                variant="default"
                                onClick={() =>
                                    pickExisting({
                                        tagId: clash.id,
                                        name: clash.name,
                                        tagKind: clash.kind,
                                    })
                                }
                            >
                                Add to it instead
                            </Button>
                        </Group>
                    )}
                </Stack>

                <Stack gap={4}>
                    <Text size="xs" c="dimmed" tt="uppercase">
                        Aliases · on unless you turn them off
                    </Text>
                    {aliases.map((name) => (
                        <Group key={name} gap="xs" wrap="nowrap">
                            <Checkbox
                                size="sm"
                                className={reviewClasses.tick}
                                checked={!off.has(name)}
                                label={name}
                                onChange={(event) => {
                                    const next = new Set(off);

                                    if (event.currentTarget.checked) {
                                        next.delete(name);
                                    } else {
                                        next.add(name);
                                    }

                                    setOff(next);
                                }}
                            />
                            <Button
                                size="compact-xs"
                                variant="subtle"
                                color="gray"
                                onClick={() => setPrimary(name)}
                            >
                                ⇄ Make primary
                            </Button>
                        </Group>
                    ))}
                    <Group gap="xs">
                        <TextInput
                            size="xs"
                            placeholder="Another alias"
                            value={draft}
                            onChange={(event) => setDraft(event.currentTarget.value)}
                            onKeyDown={(event) => {
                                if (event.key === "Enter" && draft.trim()) {
                                    setTypedNames([...typedNames, draft.trim()]);
                                    setDraft("");
                                }
                            }}
                        />
                    </Group>
                </Stack>

                {row.misreadings.length > 0 && (
                    <Stack gap={4}>
                        <Text size="xs" c="dimmed" tt="uppercase">
                            Misreadings, corrected to {row.handle} in what was read
                        </Text>
                        <Group gap="xs">
                            {row.misreadings.map((misread) => (
                                <Checkbox
                                    key={misread.text}
                                    size="sm"
                                    className={reviewClasses.tick}
                                    checked={!fixOff.has(misread.text)}
                                    label={`${misread.text} · ${plural(misread.itemCount, "item", "items")}`}
                                    onChange={(event) => {
                                        const next = new Set(fixOff);

                                        if (event.currentTarget.checked) {
                                            next.delete(misread.text);
                                        } else {
                                            next.add(misread.text);
                                        }

                                        setFixOff(next);
                                    }}
                                />
                            ))}
                        </Group>
                    </Stack>
                )}

                {error && (
                    <Alert color="oxblood" variant="light" py={6}>
                        {error}
                    </Alert>
                )}

                {laterNote === null ? (
                    <Group gap="xs">
                        <Button
                            color="brass"
                            size="xs"
                            className={reviewClasses.wrapButton}
                            loading={add.isPending}
                            disabled={
                                busy ||
                                primary.trim() === "" ||
                                picking ||
                                (existing?.unnamed === true && !renaming)
                            }
                            onClick={accept}
                        >
                            {label}
                        </Button>
                        <Button
                            size="xs"
                            h={height}
                            variant="default"
                            disabled={busy}
                            onClick={() => setLaterNote("")}
                        >
                            Later…
                        </Button>
                        <Button
                            size="xs"
                            h={height}
                            variant="subtle"
                            color="gray"
                            loading={decide.isPending}
                            disabled={busy}
                            onClick={() =>
                                decide.mutate({ key: row.key, state: "notName" }, { onError })
                            }
                        >
                            Skip
                        </Button>
                    </Group>
                ) : (
                    <Group gap="xs" align="flex-end">
                        <TextInput
                            size="sm"
                            label="A note for later (optional)"
                            placeholder="What to look up"
                            value={laterNote}
                            onChange={(event) => setLaterNote(event.currentTarget.value)}
                            autoFocus
                            maw={360}
                            style={{ flex: "1 1 240px" }}
                        />
                        <Button
                            size="xs"
                            h={height}
                            color="brass"
                            loading={decide.isPending}
                            onClick={() =>
                                decide.mutate(
                                    { key: row.key, state: "later", note: laterNote },
                                    { onError }
                                )
                            }
                        >
                            Move to Later
                        </Button>
                        <Button
                            size="xs"
                            h={height}
                            variant="subtle"
                            color="gray"
                            onClick={() => setLaterNote(null)}
                        >
                            Cancel
                        </Button>
                    </Group>
                )}
            </Stack>
        </div>
    );
};

/** A decided proposal: what was decided, and the way back. */
const DecidedRow: React.FC<{ row: NameProposal }> = ({ row }) => {
    const height = useButtonHeight();
    const bringBack = useBringBackNameProposal();
    const undo = useUndoNameProposal();
    const [error, setError] = useState<string | null>(null);
    const decision = row.decision!;
    const added = decision.state === "added";
    const action = added ? undo : bringBack;

    return (
        <div className={classes.matchRow}>
            <Thumb row={row} />
            <Stack gap={6} className={reviewClasses.breakNames} style={{ minWidth: 0 }}>
                <Group gap="xs">
                    <Text fw={600}>{row.handle}</Text>
                    {!added && decision.since > 0 && (
                        <Badge color="brass" variant="light">
                            +{decision.since} since
                        </Badge>
                    )}
                </Group>
                {row.itemCount > 0 && <Seen row={row} />}
                {added && decision.tag && (
                    <Text size="sm">
                        Added to <b>{decision.tag.name}</b> ({decision.tag.kind}) on{" "}
                        {dateOf(decision.decidedAt)}.
                    </Text>
                )}
                {!added && (
                    <Text size="sm" c="dimmed">
                        {decision.state === "later" ? "Moved to Later" : "Skipped"} on{" "}
                        {dateOf(decision.decidedAt)}.
                    </Text>
                )}
                {decision.note && <Text size="sm">“{decision.note}”</Text>}
                {error && (
                    <Alert color="oxblood" variant="light" py={6}>
                        {error}
                    </Alert>
                )}
                <Group gap="xs">
                    <Button
                        size="xs"
                        h={height}
                        variant="default"
                        loading={action.isPending}
                        onClick={() =>
                            action.mutate(
                                { key: row.key },
                                { onError: (cause) => setError(errorText(cause)) }
                            )
                        }
                    >
                        {added ? "Undo" : "Bring back"}
                    </Button>
                    {added && (
                        <Text size="xs" c="dimmed">
                            Takes its tags off, puts back what it corrected, and removes the names
                            it gave.
                        </Text>
                    )}
                </Group>
            </Stack>
        </div>
    );
};

const EMPTY: Record<NameProposalList, string> = {
    waiting: "No new names waiting. A handle read on two items or more appears here.",
    tagged: "Nothing here: every handle waiting would tag something.",
    later: "Nothing put off for later.",
    notName: "Nothing skipped.",
    added: "No names added from here yet.",
};

export const NewNames: React.FC<{
    list: NameProposalList;
    onList: (list: NameProposalList) => void;
}> = ({ list, onList }) => {
    const proposals = useNameProposals(list);
    const pages = proposals.data?.pages ?? [];
    const rows = pages.flatMap((page) => page.rows);
    const counts = pages[0]?.counts;
    const counted = (label: string, count: number | undefined): string =>
        count === undefined ? label : `${label} · ${count.toLocaleString()}`;

    return (
        <Stack gap="md">
            <SegmentedControl
                value={list}
                onChange={(value) => onList(value as NameProposalList)}
                data={[
                    { value: "waiting", label: counted("Waiting", counts?.waiting) },
                    { value: "tagged", label: counted("Already tagged", counts?.tagged) },
                    { value: "later", label: counted("Later", counts?.later) },
                    { value: "notName", label: counted("Skipped", counts?.notName) },
                    { value: "added", label: counted("Added", counts?.added) },
                ]}
                className={reviewClasses.wrapChoices}
                style={{ alignSelf: "flex-start" }}
            />
            {list === "tagged" && (
                <Text size="sm" c="dimmed">
                    Every item these are read on already carries the performer or source they would
                    go to. Adding one gives it a name to answer to for items read later, and tags
                    nothing now.
                </Text>
            )}
            {proposals.isError && (
                <Alert color="oxblood" variant="light">
                    {errorText(proposals.error)}
                </Alert>
            )}
            {proposals.isSuccess && rows.length === 0 && (
                <Text c="dimmed" size="sm">
                    {EMPTY[list]}
                </Text>
            )}
            <div>
                {rows.map((row) =>
                    list === "waiting" || list === "tagged" ? (
                        <WaitingRow key={row.key} row={row} />
                    ) : (
                        <DecidedRow key={row.key} row={row} />
                    )
                )}
            </div>
            {proposals.hasNextPage && (
                <Button
                    variant="default"
                    onClick={() => void proposals.fetchNextPage()}
                    loading={proposals.isFetchingNextPage}
                    style={{ alignSelf: "center" }}
                >
                    Show more
                </Button>
            )}
        </Stack>
    );
};
