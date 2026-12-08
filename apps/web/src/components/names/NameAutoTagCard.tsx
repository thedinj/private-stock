"use client";

import { useState } from "react";
import Link from "next/link";
import { Anchor, Button, Group, Loader, Paper, Stack, Switch, Text } from "@mantine/core";

import { useNameAutoTag, useSwitchNameAutoTag } from "@/lib/api/faces";
import { facetLabel, facetLabelPlural } from "@/lib/facetLabels";
import { untaggedMentionsHref } from "@/lib/libraryQuery";

/** Performers listed before "Show all". */
const SHOWN = 8;

const count = (n: number, one: string, many: string): string =>
    `${n.toLocaleString()} ${n === 1 ? one : many}`;

/**
 * Review › Names › By name (§5d "Tagging from a name, by itself"): the switch, and whose names
 * would tag how many items now -- each opening their Find untagged on All, since what a name would
 * tag may be photos, to look at before it is on. What it tags is under Tagged for you, where
 * "Wrong" takes it back.
 */
export const NameAutoTagCard: React.FC = () => {
    const preview = useNameAutoTag(true);
    const switchTo = useSwitchNameAutoTag();
    const [all, setAll] = useState(false);
    const data = preview.data;
    const performer = facetLabel("performer").toLowerCase();
    const performers = facetLabelPlural("performer").toLowerCase();

    if (!data) return preview.isPending ? <Loader size="sm" /> : null;

    const shown = all ? data.performers : data.performers.slice(0, SHOWN);

    return (
        <Paper withBorder radius="md" p="sm">
            <Stack gap={6}>
                <Switch
                    color="brass"
                    checked={data.enabled}
                    disabled={switchTo.isPending}
                    onChange={(event) => switchTo.mutate({ enabled: event.currentTarget.checked })}
                    label="Tag by name automatically"
                    description={
                        `A ${performer} named in a file's name, folder, title or its own details is ` +
                        "tagged on it: a full name always, a one-word name once three of its files " +
                        "are tagged by hand, a short one never. On-screen text tags only with a " +
                        "full name. Never where you said not them. Everything it tags is under Tagged for you, where Wrong takes it back."
                    }
                />
                <Text size="sm">
                    {data.items === 0
                        ? data.enabled
                            ? "On. Nothing left that a name would tag."
                            : "Nothing a name would tag right now."
                        : `${data.enabled ? "Tagging" : "Would tag"} ${count(data.items, "item", "items")} ` +
                          `for ${count(data.performers.length, performer, performers)}:`}
                </Text>
                {shown.length > 0 && (
                    <Stack gap={2}>
                        {shown.map((row) => (
                            <Group key={row.tagId} gap="xs" justify="space-between" wrap="nowrap">
                                <Anchor
                                    component={Link}
                                    prefetch={false}
                                    href={untaggedMentionsHref(row.tagId, "all")}
                                    size="sm"
                                >
                                    {row.name}
                                </Anchor>
                                <Text size="sm" c="dimmed">
                                    {row.items.toLocaleString()}
                                </Text>
                            </Group>
                        ))}
                    </Stack>
                )}
                {data.performers.length > SHOWN && (
                    <Button
                        variant="subtle"
                        color="brass"
                        size="compact-sm"
                        onClick={() => setAll(!all)}
                        style={{ alignSelf: "flex-start" }}
                    >
                        {all ? "Show fewer" : `Show all ${data.performers.length}`}
                    </Button>
                )}
            </Stack>
        </Paper>
    );
};
