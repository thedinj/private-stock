import { useState } from "react";
import { Alert, Box, Button, Group, Stack, Text } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";

import type { OcrRecheck } from "@private-stock/core";

import { SectionHead } from "@/components/library/LibraryRoom";
import { useKeepOcrCorrection, useOcrRechecks, useRestoreOcrCorrection } from "@/lib/api/ocr";
import { aliasWords } from "@/lib/matchedAlias";

import { plural } from "./OcrMatchParts";
import { OcrThumb } from "./OcrThumb";
import classes from "./OcrReview.module.scss";

/**
 * "Read right after all?" (§5d "Putting a mistake right"), above To tag.
 *
 * An accept corrected a misreading, and a name added since says the reading was right: `lyrafae`
 * was corrected to Pyra Fae before Lyra Fae was a name. Each such correction asks once, to put the
 * reading back -- the matcher then files it under the name it really is -- or to keep it, which
 * makes it the person's own correction and stops the question. Shown only when there is one.
 */

const errorText = (error: unknown): string =>
    error instanceof Error ? error.message : "That change could not be saved.";

const dateOf = (at: string): string => new Date(`${at.replace(" ", "T")}Z`).toLocaleDateString();

const RecheckRow: React.FC<{ row: OcrRecheck }> = ({ row }) => {
    const isPhone = useMediaQuery("(max-width: 48em)");
    const restore = useRestoreOcrCorrection();
    const keep = useKeepOcrCorrection();
    const [error, setError] = useState<string | null>(null);
    const target = { textNorm: row.textNorm, originalText: row.originalText };
    const busy = restore.isPending || keep.isPending;
    const names = row.namedNow
        .map((tag) =>
            tag.matchedAlias ? `${tag.tagName} (${aliasWords(tag.matchedAlias)})` : tag.tagName
        )
        .join(", ");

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
                <Text size="sm">
                    Read <b>{row.originalText}</b> on {plural(row.itemCount, "item", "items")},
                    corrected to <b>{row.text}</b> when accepted on {dateOf(row.batchAt)}.
                </Text>
                <Text size="sm" c="dimmed">
                    The reading as it was names {names}.
                </Text>
                {error && (
                    <Alert color="oxblood" variant="light" py={6}>
                        {error}
                    </Alert>
                )}
                <Group gap="xs">
                    <Button
                        color="brass"
                        size="xs"
                        h={isPhone ? 44 : 32}
                        loading={restore.isPending}
                        disabled={busy}
                        onClick={() =>
                            restore.mutate(target, {
                                onError: (cause) => setError(errorText(cause)),
                            })
                        }
                    >
                        Restore the reading
                    </Button>
                    <Button
                        variant="subtle"
                        color="gray"
                        size="xs"
                        h={isPhone ? 44 : 32}
                        loading={keep.isPending}
                        disabled={busy}
                        onClick={() =>
                            keep.mutate(target, { onError: (cause) => setError(errorText(cause)) })
                        }
                    >
                        Keep the correction
                    </Button>
                </Group>
            </Stack>
        </div>
    );
};

export const ReadRightAfterAll: React.FC = () => {
    const { data } = useOcrRechecks();

    if (!data || data.rows.length === 0) {
        return null;
    }

    return (
        <Box mb="xl">
            <SectionHead title="Read right after all?" />
            <Stack gap="md">
                {data.rows.map((row) => (
                    <RecheckRow key={`${row.textNorm}:${row.originalText}`} row={row} />
                ))}
            </Stack>
        </Box>
    );
};
