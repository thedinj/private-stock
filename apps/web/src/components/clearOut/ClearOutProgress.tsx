"use client";

import Link from "next/link";
import { Alert, Button, Group, Modal, Progress, Stack, Text } from "@mantine/core";

import { formatBytes } from "@/lib/dupeTriage";

import type { ClearOutRunState } from "./useClearOutRun";

/**
 * A send on its way to the bin, and what it did (§10j).
 *
 * Says how far it has got and lets it stop after the current batch. When it ends it says what
 * went where, and that the bin can put it all back as one clear-out.
 */

interface ClearOutProgressProps {
    state: ClearOutRunState;
    retentionDays: number;
    onStop: () => void;
    onClose: () => void;
}

/** The commonest reasons, counted, rather than a line per item. */
const reasons = (state: ClearOutRunState): [string, number][] => {
    const counts = new Map<string, number>();

    for (const failure of state.failures) {
        counts.set(failure.reason, (counts.get(failure.reason) ?? 0) + 1);
    }

    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
};

export const ClearOutProgress: React.FC<ClearOutProgressProps> = ({
    state,
    retentionDays,
    onStop,
    onClose,
}) => {
    const working = state.phase === "running" || state.phase === "stopping";
    const ended = state.phase === "done" || state.phase === "stopped" || state.phase === "failed";
    const share = state.planned > 0 ? Math.min(100, (state.trashed / state.planned) * 100) : 0;

    return (
        <Modal
            opened={state.phase !== "idle"}
            onClose={ended ? onClose : () => undefined}
            withCloseButton={ended}
            closeOnClickOutside={ended}
            closeOnEscape={ended}
            centered
            title={working ? "Sending to the bin" : "Sent to the bin"}
        >
            <Stack gap="md">
                <Progress value={share} color="oxblood" animated={working} aria-label="Sent" />
                <Text style={{ fontVariantNumeric: "tabular-nums" }}>
                    {state.trashed.toLocaleString()} of {state.planned.toLocaleString()} items ·{" "}
                    {formatBytes(state.bytes)}
                </Text>

                {state.failures.length > 0 && (
                    <Alert color="oak" variant="light" title="Some stayed">
                        <Stack gap={2}>
                            {reasons(state).map(([reason, count]) => (
                                <Text key={reason} size="sm">
                                    {count.toLocaleString()} · {reason}
                                </Text>
                            ))}
                        </Stack>
                    </Alert>
                )}

                {state.error && (
                    <Alert color="oxblood" variant="light" title="The send stopped">
                        {state.error}. What was sent so far is in the bin.
                    </Alert>
                )}

                {ended && (
                    <Text size="sm" c="dimmed">
                        {state.phase === "stopped" ? "Stopped part way. " : ""}
                        The bin holds it as one clear-out, restorable whole for{" "}
                        {retentionDays === 1 ? "a day" : `${retentionDays} days`}. The files stay at
                        their paths until the purge.
                    </Text>
                )}

                <Group justify="flex-end">
                    {working && (
                        <Button
                            variant="default"
                            onClick={onStop}
                            disabled={state.phase === "stopping"}
                        >
                            {state.phase === "stopping" ? "Stopping…" : "Stop after this batch"}
                        </Button>
                    )}
                    {ended && (
                        <>
                            <Button variant="subtle" component={Link} href="/review/trash">
                                Open the bin
                            </Button>
                            <Button onClick={onClose}>Done</Button>
                        </>
                    )}
                </Group>
            </Stack>
        </Modal>
    );
};
