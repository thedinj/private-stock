"use client";

import { useState } from "react";
import Link from "next/link";
import { Alert, Anchor, Button, Group, Paper, SegmentedControl, Stack, Text } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";

import type { SamePersonList as List, SamePersonPair, SamePersonSide } from "@private-stock/core";

import { PerformerPicture } from "@/components/faces/PerformerPicture";
import classes from "@/components/review/Review.module.scss";
import { MergeTagDialog } from "@/components/tags/TagDialogs";
import { useBringBackSamePerson, useDecideSamePerson, useSamePerson } from "@/lib/api/samePerson";

/**
 * One person, two tags (§5f): pairs of performers whose faces, items or names say may be one
 * person, side by side with the evidence in words. Same person opens the vocabulary's merge on the
 * pair, folding the smaller into the larger with its name kept as an alias; Different people and
 * Later move the pair to their lists, and Bring back moves it home. Nothing here is one-way but
 * the merge, which says so itself.
 */

const EMPTY: Record<List, string> = {
    waiting: "No two performers look like one person just now.",
    later: "Nothing put off.",
    different: "No pair has been said to be two people.",
};

const items = (count: number): string => `${count} ${count === 1 ? "item" : "items"}`;

/** The evidence, in words. */
const evidence = (pair: SamePersonPair): string => {
    const a = pair.performer.tag.name;
    const b = pair.other.tag.name;
    const alike =
        pair.similarity === null ? "" : ` Their faces are ${pair.similarity.toFixed(2)} alike.`;

    // Quoted, since the two may be aliases rather than the names above.
    const called = pair.names
        ? ` “${pair.names.performer}” is close to “${pair.names.other}”.`
        : "";

    switch (pair.kind) {
        case "names":
            return `${called.trim() || "Their names were close when this was found."}${alike}`;
        case "faces":
            return `Their faces are ${pair.similarity?.toFixed(2)} alike, and each looks more like the other than like anybody else.${called}`;
        case "noOwnFace":
            return `${b}'s face is on ${pair.items} of ${a}'s ${pair.outOf} items with people in them, and every face on them is already somebody else's.${alike}${called}`;
        case "onePerson":
            return `${pair.items} of ${a}'s ${pair.outOf} items carry both, with one person on screen in each.${alike}${called}`;
    }
};

const useButtonHeight = (): number => (useMediaQuery("(max-width: 48em)") ? 44 : 32);

const Side: React.FC<{ side: SamePersonSide }> = ({ side }) => (
    <Group gap="sm" wrap="nowrap" align="flex-start" style={{ flex: "1 1 220px", minWidth: 0 }}>
        <PerformerPicture url={side.pictureUrl} width={58} />
        <Stack gap={2} style={{ minWidth: 0 }}>
            <Anchor
                component={Link}
                prefetch={false}
                href={`/tags/${encodeURIComponent(side.tag.id)}`}
                fw={600}
                className={classes.nameLink}
            >
                {side.tag.name}
            </Anchor>
            <Text size="xs" c="dimmed">
                {items(side.tag.mediaCount ?? 0)}
            </Text>
            {(side.tag.aliases?.length ?? 0) > 0 && (
                <Text size="xs" c="dimmed" lineClamp={2}>
                    also {side.tag.aliases!.join(", ")}
                </Text>
            )}
        </Stack>
    </Group>
);

const PairRow: React.FC<{
    pair: SamePersonPair;
    onMerge: (from: SamePersonSide, into: SamePersonSide) => void;
}> = ({ pair, onMerge }) => {
    const height = useButtonHeight();
    const decide = useDecideSamePerson();
    const bringBack = useBringBackSamePerson();
    const ids = { tagId: pair.performer.tag.id, otherTagId: pair.other.tag.id };
    const busy = decide.isPending || bringBack.isPending;
    const error = decide.error ?? bringBack.error;
    // The smaller is folded into the larger by default: fewer items move, and the name that
    // most items already answer to is the one kept.
    const [from, into] =
        (pair.performer.tag.mediaCount ?? 0) <= (pair.other.tag.mediaCount ?? 0)
            ? [pair.performer, pair.other]
            : [pair.other, pair.performer];

    return (
        <Paper withBorder p="md" radius="md" className={classes.breakNames}>
            <Stack gap="sm">
                <Group gap="md" align="flex-start" wrap="wrap">
                    <Side side={pair.performer} />
                    <Side side={pair.other} />
                </Group>
                <Text size="sm">{evidence(pair)}</Text>
                {pair.since !== null && pair.since > 0 && (
                    <Text size="xs" c="brass.4">
                        {items(pair.since)} more say so since it was put off
                    </Text>
                )}
                {error && (
                    <Alert color="oxblood" variant="light">
                        {error instanceof Error ? error.message : "That could not be saved."}
                    </Alert>
                )}
                <Group gap="xs" wrap="wrap">
                    <Button className={classes.wrapButton} onClick={() => onMerge(from, into)}>
                        Same person: merge into {into.tag.name}
                    </Button>
                    <Button
                        className={classes.wrapButton}
                        variant="subtle"
                        color="gray"
                        onClick={() => onMerge(into, from)}
                    >
                        into {from.tag.name} instead
                    </Button>
                    {pair.list === "waiting" ? (
                        <>
                            <Button
                                h={height}
                                variant="default"
                                disabled={busy}
                                onClick={() => decide.mutate({ ...ids, state: "different" })}
                            >
                                Different people
                            </Button>
                            <Button
                                h={height}
                                variant="default"
                                disabled={busy}
                                onClick={() => decide.mutate({ ...ids, state: "later" })}
                            >
                                Later
                            </Button>
                        </>
                    ) : (
                        <Button
                            h={height}
                            variant="default"
                            disabled={busy}
                            onClick={() => bringBack.mutate(ids)}
                        >
                            Bring back
                        </Button>
                    )}
                </Group>
            </Stack>
        </Paper>
    );
};

export const SamePersonList: React.FC<{
    list: List;
    onList: (list: List) => void;
    /** Only the pairs this performer is in. */
    tagId?: string;
}> = ({ list, onList, tagId }) => {
    const query = useSamePerson(list, tagId);
    const counts = query.data?.counts;
    const [merging, setMerging] = useState<{ from: SamePersonSide; into: SamePersonSide } | null>(
        null
    );
    const [message, setMessage] = useState<string | null>(null);
    const counted = (label: string, count: number | undefined): string =>
        count === undefined ? label : `${label} · ${count.toLocaleString()}`;

    return (
        <Stack gap="md">
            <SegmentedControl
                value={list}
                onChange={(value) => onList(value as List)}
                data={[
                    { value: "waiting", label: counted("Waiting", counts?.waiting) },
                    { value: "later", label: counted("Later", counts?.later) },
                    { value: "different", label: counted("Different people", counts?.different) },
                ]}
                className={classes.wrapChoices}
                style={{ alignSelf: "flex-start" }}
            />
            {message && (
                <Alert
                    color="brass"
                    variant="light"
                    withCloseButton
                    onClose={() => setMessage(null)}
                >
                    {message}
                </Alert>
            )}
            {query.isError && (
                <Alert color="oxblood" variant="light">
                    {query.error instanceof Error ? query.error.message : "Could not load these."}
                </Alert>
            )}
            {query.isSuccess && query.data.pairs.length === 0 && (
                <Text c="dimmed" size="sm">
                    {EMPTY[list]}
                </Text>
            )}
            {query.data?.pairs.map((pair) => (
                <PairRow
                    key={`${pair.performer.tag.id}|${pair.other.tag.id}`}
                    pair={pair}
                    onMerge={(from, into) => {
                        setMessage(null);
                        // The one with a name stays, whichever way was pressed (§6 "Mystery
                        // performers"): folding it into a label would only move the name.
                        setMerging(
                            into.tag.unnamed && !from.tag.unnamed
                                ? { from: into, into: from }
                                : { from, into }
                        );
                    }}
                />
            ))}
            {merging && (
                <MergeTagDialog
                    key={`${merging.from.tag.id}|${merging.into.tag.id}`}
                    tag={merging.from.tag}
                    scope="public"
                    opened
                    into={{ id: merging.into.tag.id, name: merging.into.tag.name }}
                    onClose={() => setMerging(null)}
                    onDone={(done) =>
                        setMessage(
                            `${merging.from.tag.name} is ${merging.into.tag.name} now. ${done}.`
                        )
                    }
                />
            )}
        </Stack>
    );
};
