"use client";

import { useState } from "react";
import { Alert, Button, Group, Stack, Text } from "@mantine/core";

import { useTagBatches, useUndoBatch } from "@/lib/api/tags";

/** The newest few: a withdrawal is nearly always of something just done. */
const SHOWN = 5;

/** Taggings made on many items at once, newest first, each of which can be withdrawn (§6). */
export const BulkTaggings: React.FC = () => {
    const [done, setDone] = useState<string | null>(null);
    const [all, setAll] = useState(false);
    const { data, error } = useTagBatches();
    const undo = useUndoBatch((result) =>
        setDone(`Withdrawn — ${result.removed} tag${result.removed === 1 ? "" : "s"} removed`)
    );
    const pending = (data?.batches ?? []).filter((batch) => !batch.undoneAt);
    const problem = error ?? undo.error;

    return (
        <Stack gap="xs">
            {done && (
                <Alert variant="light" color="brass" onClose={() => setDone(null)} withCloseButton>
                    {done}
                </Alert>
            )}
            {problem && (
                <Alert variant="light" color="oxblood">
                    {problem.message}
                </Alert>
            )}
            {data && pending.length === 0 && (
                <Text size="sm" c="dimmed">
                    Nothing to withdraw.
                </Text>
            )}
            {(all ? pending : pending.slice(0, SHOWN)).map((batch) => (
                <Group key={batch.id} justify="space-between" wrap="nowrap">
                    <Stack gap={0} miw={0}>
                        <Text size="sm" lineClamp={2} style={{ overflowWrap: "anywhere" }}>
                            {batch.summary}
                        </Text>
                        <Text size="xs" c="dimmed">
                            {new Date(batch.createdAt).toLocaleString()}
                        </Text>
                    </Stack>
                    <Button
                        mih={44}
                        variant="subtle"
                        color="oxblood"
                        style={{ flexShrink: 0 }}
                        loading={undo.isPending && undo.variables === batch.id}
                        onClick={() => undo.mutate(batch.id)}
                    >
                        Withdraw
                    </Button>
                </Group>
            ))}
            {!all && pending.length > SHOWN && (
                <Button
                    mih={44}
                    variant="subtle"
                    color="brass"
                    style={{ alignSelf: "flex-start" }}
                    onClick={() => setAll(true)}
                >
                    Show all {pending.length}
                </Button>
            )}
        </Stack>
    );
};
