"use client";

import { useState } from "react";
import { Alert, Button, Card, Code, CopyButton, Group, Stack, Text, Title } from "@mantine/core";

import { useAdminSettings } from "@/lib/api/adminSettings";
import { useDesktopStatus, useMakeDesktopKey } from "@/lib/api/ocr";

import { StageSwitch } from "../admin/StageSwitch";

const errorText = (error: unknown): string =>
    error instanceof Error ? error.message : "That did not work.";

/** SQLite's `CURRENT_TIMESTAMP` is UTC without a zone; say so before the browser reads it. */
const when = (at: string): string =>
    new Date(`${at.replace(" ", "T")}Z`).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
    });

/**
 * The desktop helper (§5d "A second reading on the desktop"): its switch, one line saying what it
 * last did, and its key.
 *
 * Says only what an administrator acts on. The helper's schedule and models are its own config,
 * on its own machine; this page cannot see them and does not pretend to.
 */
export const DesktopHelperCard: React.FC = () => {
    const admin = useAdminSettings();
    const status = useDesktopStatus();
    const makeKey = useMakeDesktopKey();
    const [key, setKey] = useState<string | null>(null);
    const stage = admin.data?.stages.find((candidate) => candidate.name === "ocrDesktop");
    const data = status.data;
    const day = data?.lastDay;

    return (
        <Card p="md">
            <Stack gap="sm">
                <Group justify="space-between" wrap="wrap" gap="sm">
                    <Title order={4}>Desktop helper</Title>
                    {stage && <StageSwitch stage={stage} label="Read again on the desktop" />}
                </Group>

                <Text size="sm" c="dimmed">
                    A GPU reader on another computer reads each item a second time, overnight, and
                    keeps what Tesseract missed beside what it found.
                </Text>

                {data && (
                    <Text size="sm">
                        {data.lastSeenAt
                            ? `Last reported ${when(data.lastSeenAt)}.`
                            : "Has not reported yet."}
                        {day && day.done + day.empty + day.failed > 0
                            ? ` In the last day: ${day.done.toLocaleString()} with text, ${day.empty.toLocaleString()} without${
                                  day.failed ? `, ${day.failed.toLocaleString()} failed` : ""
                              }.`
                            : ""}
                    </Text>
                )}

                {key ? (
                    <Stack gap={4}>
                        <Group gap="xs" wrap="nowrap">
                            <Code style={{ overflowWrap: "anywhere" }}>{key}</Code>
                            <CopyButton value={key}>
                                {({ copied, copy }) => (
                                    <Button size="xs" variant="default" onClick={copy}>
                                        {copied ? "Copied" : "Copy"}
                                    </Button>
                                )}
                            </CopyButton>
                        </Group>
                        <Text size="xs" c="dimmed">
                            Shown once. It goes in the helper&apos;s config; the previous key no
                            longer works.
                        </Text>
                    </Stack>
                ) : (
                    <Group>
                        <Button
                            size="xs"
                            variant="default"
                            loading={makeKey.isPending}
                            onClick={() =>
                                makeKey.mutate(undefined, { onSuccess: (made) => setKey(made.key) })
                            }
                        >
                            {data?.hasKey ? "Make a new key" : "Make a key"}
                        </Button>
                    </Group>
                )}

                {(status.isError || makeKey.isError) && (
                    <Alert color="oxblood" variant="light">
                        {errorText(status.error ?? makeKey.error)}
                    </Alert>
                )}
            </Stack>
        </Card>
    );
};
