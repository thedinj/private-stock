"use client";

import Link from "next/link";
import { Button, Card, Group, Stack, Text, Title } from "@mantine/core";

/**
 * Finding out which "unplayable" videos the household's devices play anyway (§8).
 *
 * `assessPlayback` decides once for every device. The check page tries samples of each kind in
 * whichever browser opens it.
 */
export const PlaybackCheckCard: React.FC = () => (
    <Card p="md">
        <Stack gap="sm">
            <Title order={4}>Playback check</Title>
            <Text size="sm" c="dimmed">
                Tries a few of each kind of file a browser is expected to refuse, on whichever
                device opens it. Open it on each phone and computer you watch on.
            </Text>
            <Group>
                <Button component={Link} href="/admin/playback-check" variant="light" color="brass">
                    Check this device
                </Button>
            </Group>
        </Stack>
    </Card>
);
