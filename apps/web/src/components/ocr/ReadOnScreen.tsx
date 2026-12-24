import { useState } from "react";
import {
    Alert,
    Badge,
    Button,
    Center,
    Group,
    Loader,
    Stack,
    Switch,
    Text,
    TextInput,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { useQueryClient } from "@tanstack/react-query";

import type { OcrCorrectionGroup, OcrReadOn, OcrReadOnRow } from "@private-stock/core";

import { LoadFailed } from "@/components/LoadFailed";
import {
    refreshCorrections,
    useDismissOcrString,
    useEditOcrString,
    useOcrReadOn,
    useRestoreOcrCorrection,
    useTrustReadings,
    useUndoOcrMatch,
    useUntagOcrString,
} from "@/lib/api/ocr";
import { useUndoBatch } from "@/lib/api/tags";
import { aliasWords } from "@/lib/matchedAlias";

import { plural } from "./OcrMatchParts";
import { OcrThumb } from "./OcrThumb";
import classes from "./OcrReview.module.scss";

/**
 * A performer's or source's "Read on screen" (§5d "Putting a mistake right"): every string that
 * names them, starting from the tag rather than the text.
 *
 * A wrong accept shows here first -- `lyrafae` corrected to Pyra Fae is a row on Pyra Fae's page
 * saying what it read and that an accept rewrote it -- so the corrections sort to the top, each
 * with the way back: put the reading back, or undo the accept that made it. A string can be
 * corrected for every item it is read on, stop tagging by itself, be taken off the tag's items as
 * a whole, or be dismissed as never read.
 */

const errorText = (error: unknown): string =>
    error instanceof Error ? error.message : "That change could not be saved.";

const dateOf = (at: string | null): string =>
    at ? new Date(`${at.replace(" ", "T")}Z`).toLocaleDateString() : "";

/** Touch targets stay 44px on a phone; a desktop row of five buttons can be tighter. */
const useButtonHeight = (): number => (useMediaQuery("(max-width: 48em)") ? 44 : 32);

const STATE_LABEL: Record<string, string> = {
    accepted: "Tags by itself",
    rejected: "Never",
    open: "Waiting in To tag",
};

const CorrectionLine: React.FC<{
    row: OcrReadOnRow;
    group: OcrCorrectionGroup;
    onError: (message: string) => void;
}> = ({ row, group, onError }) => {
    const queryClient = useQueryClient();
    const restore = useRestoreOcrCorrection();
    const undo = useUndoBatch(() => refreshCorrections(queryClient, []));
    const height = useButtonHeight();
    const busy = restore.isPending || undo.isPending;

    const who = group.batchUndone
        ? "corrected by an accept since undone"
        : group.batchId
          ? `corrected when accepted, ${dateOf(group.batchAt)}`
          : "corrected by hand";

    return (
        <Group gap="xs" wrap="wrap">
            <Text size="sm" style={{ minWidth: 0 }}>
                Read <b>{group.originalText}</b> on {plural(group.itemCount, "item", "items")} ·{" "}
                <Text span c="dimmed" size="sm">
                    {who}
                </Text>
            </Text>
            <Group gap={4} wrap="nowrap">
                <Button
                    variant="light"
                    color="brass"
                    size="xs"
                    h={height}
                    loading={restore.isPending}
                    disabled={busy}
                    onClick={() =>
                        restore.mutate(
                            { textNorm: row.textNorm, originalText: group.originalText },
                            { onError: (error) => onError(errorText(error)) }
                        )
                    }
                >
                    Restore reading
                </Button>
                {group.batchId && (
                    <Button
                        variant="subtle"
                        color="gray"
                        size="xs"
                        h={height}
                        loading={undo.isPending}
                        disabled={busy}
                        onClick={() =>
                            group.batchId &&
                            undo.mutate(group.batchId, {
                                onError: (error) => onError(errorText(error)),
                            })
                        }
                    >
                        Undo the accept
                    </Button>
                )}
            </Group>
        </Group>
    );
};

const ReadOnRowView: React.FC<{ row: OcrReadOnRow; tagId: string; tagName: string }> = ({
    row,
    tagId,
    tagName,
}) => {
    const isPhone = useMediaQuery("(max-width: 48em)");
    const height = useButtonHeight();
    const queryClient = useQueryClient();
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(row.text);
    const [confirm, setConfirm] = useState<"untag" | "dismiss" | null>(null);
    const [error, setError] = useState<string | null>(null);

    const edit = useEditOcrString();
    const untag = useUntagOcrString();
    const dismiss = useDismissOcrString();
    const withdraw = useUndoOcrMatch();
    const busy = edit.isPending || untag.isPending || dismiss.isPending || withdraw.isPending;
    const onError = (cause: unknown) => setError(errorText(cause));

    return (
        <div className={classes.matchRow}>
            {row.sample ? (
                <OcrThumb
                    mediaId={row.sample.mediaId}
                    frame={row.sample.frame}
                    coverUrl={row.sample.coverUrl}
                    box={row.sample.box}
                    atMs={row.sample.atMs}
                    width={isPhone ? 280 : 120}
                    label={row.text}
                />
            ) : (
                <span />
            )}
            <Stack gap={6} style={{ minWidth: 0 }}>
                <div className={classes.head}>
                    {editing ? (
                        <TextInput
                            value={draft}
                            onChange={(event) => setDraft(event.currentTarget.value)}
                            aria-label="Corrected text"
                            style={{ flex: 1, minWidth: 0 }}
                            autoFocus
                        />
                    ) : (
                        <Text component="span" className={classes.string}>
                            {row.text}
                        </Text>
                    )}
                    <Badge
                        size="sm"
                        variant="light"
                        color={row.state === "accepted" ? "brass" : "gray"}
                        className={classes.badge}
                    >
                        {STATE_LABEL[row.state ?? "open"]}
                    </Badge>
                    {busy && <Loader size="xs" />}
                </div>
                <Text className={classes.stats}>
                    Read on {plural(row.itemCount, "item", "items")} · {row.taggedCount} tagged{" "}
                    {tagName}
                    {row.matchedAlias && ` · ${aliasWords(row.matchedAlias)}`}
                    {row.kind === "near" ? " · a misreading" : ""}
                </Text>

                {row.corrections.map((group) => (
                    <CorrectionLine
                        key={`${group.originalText}:${group.batchId ?? "hand"}`}
                        row={row}
                        group={group}
                        onError={setError}
                    />
                ))}

                {error && (
                    <Alert color="oxblood" variant="light" py={6}>
                        {error}
                    </Alert>
                )}

                {editing ? (
                    <Group gap="xs">
                        <Button
                            color="brass"
                            size="xs"
                            h={height}
                            loading={edit.isPending}
                            disabled={!draft.trim() || draft.trim() === row.text}
                            onClick={() =>
                                edit.mutate(
                                    {
                                        textNorm: row.textNorm,
                                        text: draft,
                                        expectedCount: row.itemCount,
                                    },
                                    { onSuccess: () => setEditing(false), onError }
                                )
                            }
                        >
                            Correct on {plural(row.itemCount, "item", "items")}
                        </Button>
                        <Button
                            variant="subtle"
                            color="gray"
                            size="xs"
                            h={height}
                            onClick={() => {
                                setEditing(false);
                                setDraft(row.text);
                            }}
                        >
                            Cancel
                        </Button>
                    </Group>
                ) : confirm ? (
                    <Group gap="xs">
                        <Text size="sm">
                            {confirm === "untag"
                                ? `Take ${tagName} off ${plural(row.taggedCount, "item", "items")} showing this text?`
                                : `Dismiss this text on ${plural(row.itemCount, "item", "items")}?`}
                        </Text>
                        <Button
                            color="oxblood"
                            size="xs"
                            h={height}
                            loading={untag.isPending || dismiss.isPending}
                            onClick={() =>
                                confirm === "untag"
                                    ? untag.mutate(
                                          {
                                              textNorm: row.textNorm,
                                              tagId,
                                              expectedCount: row.taggedCount,
                                          },
                                          { onSuccess: () => setConfirm(null), onError }
                                      )
                                    : dismiss.mutate(
                                          { textNorm: row.textNorm },
                                          { onSuccess: () => setConfirm(null), onError }
                                      )
                            }
                        >
                            {confirm === "untag" ? "Take it off" : "Dismiss"}
                        </Button>
                        <Button
                            variant="subtle"
                            color="gray"
                            size="xs"
                            h={height}
                            onClick={() => setConfirm(null)}
                        >
                            Cancel
                        </Button>
                    </Group>
                ) : (
                    <Group gap={4} wrap="wrap">
                        <Button
                            variant="subtle"
                            color="gray"
                            size="xs"
                            h={height}
                            disabled={busy || row.itemCount === 0}
                            onClick={() => {
                                setDraft(row.text);
                                setEditing(true);
                            }}
                        >
                            Edit text
                        </Button>
                        {row.state === "accepted" && (
                            <Button
                                variant="subtle"
                                color="gray"
                                size="xs"
                                h={height}
                                disabled={busy}
                                onClick={() =>
                                    withdraw.mutate(
                                        { matchIds: [row.matchId] },
                                        {
                                            onSuccess: (result) =>
                                                refreshCorrections(queryClient, result.mediaIds),
                                            onError,
                                        }
                                    )
                                }
                            >
                                Stop tagging
                            </Button>
                        )}
                        {row.taggedCount > 0 && (
                            <Button
                                variant="subtle"
                                color="gray"
                                size="xs"
                                h={height}
                                disabled={busy}
                                onClick={() => setConfirm("untag")}
                            >
                                Not {tagName}
                            </Button>
                        )}
                        {row.itemCount > 0 && (
                            <Button
                                variant="subtle"
                                color="gray"
                                size="xs"
                                h={height}
                                disabled={busy}
                                onClick={() => setConfirm("dismiss")}
                            >
                                Dismiss text
                            </Button>
                        )}
                    </Group>
                )}
            </Stack>
        </div>
    );
};

/**
 * A source's "Tag misreadings automatically" (§5d "A trusted source"): every reading of it on
 * screen, misspelt or short, tags by itself rather than waiting in To tag. The text is left as read.
 */
const TrustSwitch: React.FC<{
    tagId: string;
    tagName: string;
    trust: NonNullable<OcrReadOn["trust"]>;
}> = ({ tagId, tagName, trust }) => {
    const change = useTrustReadings(tagId);

    return (
        <Stack gap={4}>
            <Switch
                color="brass"
                checked={trust.trusted}
                disabled={change.isPending}
                onChange={(event) => change.mutate({ trusted: event.currentTarget.checked })}
                label="Tag misreadings automatically"
                description={
                    `Every reading of ${tagName} on screen tags by itself, misspelt or not, instead ` +
                    "of waiting in To tag. The text stays as it was read. What it tags is under " +
                    "Tagged for you, and Rules withdraws any of it."
                }
            />
            {trust.trusted && !trust.namesSwitchOn && (
                <Text size="sm" c="oxblood">
                    Waiting: this works while Tag by name automatically is on, under Review › Names
                    › By name.
                </Text>
            )}
            {change.error && (
                <Alert color="oxblood" variant="light" py={6}>
                    {errorText(change.error)}
                </Alert>
            )}
        </Stack>
    );
};

export const ReadOnScreen: React.FC<{ tagId: string; tagName: string }> = ({ tagId, tagName }) => {
    const { data, error, isLoading, refetch } = useOcrReadOn(tagId);

    if (error) {
        return <LoadFailed error={error} what="what was read" onRetry={() => void refetch()} />;
    }

    if (isLoading || !data) {
        return (
            <Center h={160}>
                <Loader size="sm" color="brass" />
            </Center>
        );
    }

    const trust = data.trust && <TrustSwitch tagId={tagId} tagName={tagName} trust={data.trust} />;

    if (data.rows.length === 0) {
        return (
            <Stack gap="md">
                {trust}
                <Text c="dimmed" size="sm">
                    Nothing read on screen names {tagName} yet.
                </Text>
            </Stack>
        );
    }

    return (
        <Stack gap="md">
            {trust}
            <Text size="sm" c="dimmed">
                Text read on screen that names {tagName}, corrections first. A rule tags every item
                its text is read on; anything here can be put back.
            </Text>
            {data.rows.map((row) => (
                <ReadOnRowView key={row.matchId} row={row} tagId={tagId} tagName={tagName} />
            ))}
        </Stack>
    );
};
