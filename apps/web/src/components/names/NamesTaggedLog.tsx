import { useCallback, useState } from "react";
import { Alert, Button, Loader, Stack, Text } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { useQueryClient } from "@tanstack/react-query";

import type { FaceHistoryEntry, OcrRuleTag, OcrRuleTagPage } from "@private-stock/core";

import { FaceHistoryRow } from "@/components/faces/FaceHistorySheet";
import { shortDay } from "@/components/ocr/OcrMatchParts";
import classes from "@/components/ocr/OcrReview.module.scss";
import { OcrThumb } from "@/components/ocr/OcrThumb";
import { VirtualFeed } from "@/components/ocr/VirtualFeed";
import reviewClasses from "@/components/review/Review.module.scss";
import { useFaceHistory } from "@/lib/api/faces";
import { patchInfinite, useOcrRuleTags, useUndoRuleTag } from "@/lib/api/ocr";
import { queryKeys } from "@/lib/api/queryKeys";
import { facetLabel } from "@/lib/facetLabels";
import { aliasWords } from "@/lib/matchedAlias";

const errorText = (error: unknown): string =>
    error instanceof Error ? error.message : "That change could not be saved.";

/** SQLite's "YYYY-MM-DD HH:MM:SS" is UTC; an ISO string says so itself. */
const timeOf = (at: string): number =>
    Date.parse(at.includes("T") ? at : `${at.replace(" ", "T")}Z`);

type Row =
    | { source: "screen"; key: string; at: number; row: OcrRuleTag }
    | { source: "name"; key: string; at: number; entry: FaceHistoryEntry };

const ScreenEntry: React.FC<{ row: OcrRuleTag; busy: boolean; onUndo: () => void }> = ({
    row,
    busy,
    onUndo,
}) => {
    const isPhone = useMediaQuery("(max-width: 48em)");

    return (
        <div className={classes.matchRow}>
            <OcrThumb
                mediaId={row.mediaId}
                frame={row.frame}
                coverUrl={row.coverUrl}
                box={row.box}
                atMs={row.atMs}
                width={isPhone ? 280 : 120}
                label={row.fileName}
            />
            <div style={{ minWidth: 0 }}>
                <div className={classes.head}>
                    <Text component="span" className={classes.itemTitle}>
                        {row.fileName}
                    </Text>
                    <Text component="span" className={classes.stats}>
                        Read on screen · {shortDay(row.createdAt)}
                    </Text>
                </div>
                <Text size="sm" mt={4}>
                    <Text component="span" fw={500} className={classes.candidateName}>
                        {row.tagName}
                    </Text>{" "}
                    <Text component="span" className={classes.about}>
                        {facetLabel(row.tagKind)}
                        {row.matchedAlias && ` · ${aliasWords(row.matchedAlias)}`}
                    </Text>
                </Text>
                {row.text && (
                    <Text className={classes.string} mt={2}>
                        “{row.text}”
                    </Text>
                )}
                <Button
                    mt="xs"
                    size={isPhone ? "md" : "compact-sm"}
                    className={isPhone ? reviewClasses.wrapButton : undefined}
                    variant="subtle"
                    color="oxblood"
                    loading={busy}
                    onClick={onUndo}
                >
                    Take {row.tagName} off
                </Button>
            </div>
        </div>
    );
};

/**
 * Review › Names › Tagged for you: everything a name tagged by itself, newest first, in one list
 * -- what OCR's rules tagged from text read on screen (§5d "An accepted pair is a rule"), one
 * item a row, and what names in file names, titles and details tagged (§5d "Tagging from a name,
 * by itself"), one performer a run.
 *
 * One list over two sources, each undone its own way: taking an OCR tag off declines the rule for
 * that item; "Wrong" on a name's run takes its tags off and says not them on those items. Either
 * way the tag does not come back. Both are paged newest first, so a row is shown only once neither
 * source could still have a newer one to load ahead of it.
 */
export const NamesTaggedLog: React.FC<{ readsScreens: boolean }> = ({ readsScreens }) => {
    const queryClient = useQueryClient();
    const screen = useOcrRuleTags(readsScreens);
    const named = useFaceHistory("app", null, "only");
    const undo = useUndoRuleTag();
    const [busy, setBusy] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const screenRows = readsScreens ? (screen.data?.pages.flatMap((page) => page.rows) ?? []) : [];
    const nameEntries = named.data?.pages.flatMap((page) => page.entries) ?? [];
    const screenMore = readsScreens && screen.hasNextPage;
    const namedMore = named.hasNextPage;

    // The oldest a source has loaded, while it has more: nothing older is certain yet.
    const oldest = (times: number[]): number => (times.length > 0 ? Math.min(...times) : Infinity);
    const cutoff = Math.max(
        screenMore ? oldest(screenRows.map((row) => timeOf(row.createdAt))) : -Infinity,
        namedMore ? oldest(nameEntries.map((entry) => timeOf(entry.createdAt))) : -Infinity
    );
    const rows: Row[] = [
        ...screenRows.map((row): Row => ({
            source: "screen",
            key: `s:${row.id}`,
            at: timeOf(row.createdAt),
            row,
        })),
        ...nameEntries.map((entry): Row => ({
            source: "name",
            key: `n:${entry.id}`,
            at: timeOf(entry.createdAt),
            entry,
        })),
    ]
        .filter((row) => row.at >= cutoff)
        .sort((a, b) => b.at - a.at);

    const takeOff = (row: OcrRuleTag): void => {
        setBusy(row.id);
        undo.mutate(
            { id: row.id },
            {
                onSuccess: () =>
                    patchInfinite<OcrRuleTagPage, OcrRuleTag>(
                        queryClient,
                        queryKeys.ocr.ruleTags(),
                        (page) => page.rows,
                        (page, pageRows) => ({ ...page, rows: pageRows }),
                        (entry) => (entry.id === row.id ? null : entry)
                    ),
                onError: (failure) => setError(errorText(failure)),
                onSettled: () => setBusy(null),
            }
        );
    };

    const loadMore = useCallback(() => {
        if (screenMore && !screen.isFetchingNextPage) void screen.fetchNextPage();
        if (namedMore && !named.isFetchingNextPage) void named.fetchNextPage();
    }, [screen, named, screenMore, namedMore]);

    const pending = (readsScreens && screen.isPending) || named.isPending;
    const failure = (readsScreens ? screen.error : null) ?? named.error;

    return (
        <Stack gap="md">
            <Text size="sm" c="dimmed">
                What names tagged by themselves, newest first
                {readsScreens ? ": read on screen, or in a file's name, title or details" : ""}.
                Taking a tag off here keeps it from coming back on those items.
            </Text>

            {error && (
                <Alert
                    color="oxblood"
                    variant="light"
                    withCloseButton
                    onClose={() => setError(null)}
                >
                    {error}
                </Alert>
            )}

            {pending ? (
                <Loader size="sm" />
            ) : failure ? (
                <Alert color="oxblood" variant="light">
                    {errorText(failure)}
                </Alert>
            ) : rows.length === 0 && !screenMore && !namedMore ? (
                <Text c="dimmed" size="sm">
                    {readsScreens
                        ? "Nothing yet. Once you tag a name from the queue, items read with the same text afterwards are tagged by themselves and listed here, as is everything tagging by name does once it is on."
                        : "Nothing yet. Everything tagging by name does once it is on is listed here."}
                </Text>
            ) : (
                <VirtualFeed
                    items={rows}
                    keyOf={(row) => row.key}
                    estimate={120}
                    hasMore={screenMore || namedMore}
                    loadingMore={screen.isFetchingNextPage || named.isFetchingNextPage}
                    onLoadMore={loadMore}
                    render={(row) =>
                        row.source === "screen" ? (
                            <ScreenEntry
                                row={row.row}
                                busy={busy === row.row.id}
                                onUndo={() => takeOff(row.row)}
                            />
                        ) : (
                            <div style={{ paddingBlock: 6 }}>
                                <FaceHistoryRow entry={row.entry} />
                            </div>
                        )
                    }
                />
            )}
        </Stack>
    );
};
