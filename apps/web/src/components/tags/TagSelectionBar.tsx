"use client";

import { useState } from "react";
import { Button, Group, Paper, Text } from "@mantine/core";

import type { DescribedKind } from "@private-stock/core";

import barClasses from "@/components/library/SelectionBar.module.scss";
import { HoldBottomBar } from "@/components/shell/HoldBottomBar";
import { facetLabel, facetLabelPlural } from "@/lib/facetLabels";

import { TagKeywordDialog } from "./TagKeywordEditor";

/**
 * What to do with the performers or sources ticked in the table (§6 "Keywords on performers and
 * sources"): put keywords on them, or take them off. The library's own bar, for its one verb.
 */
export const TagSelectionBar: React.FC<{
    kind: DescribedKind;
    tagIds: string[];
    onClear: () => void;
}> = ({ kind, tagIds, onClear }) => {
    const [editing, setEditing] = useState(false);
    const noun = (tagIds.length === 1 ? facetLabel(kind) : facetLabelPlural(kind)).toLowerCase();

    return (
        <Paper className={barClasses.bar} shadow="md" radius="md" withBorder>
            <HoldBottomBar />
            <Group gap="sm" justify="center">
                <Text size="sm" fw={500}>
                    {tagIds.length} {noun}
                </Text>
                <Button size="sm" color="brass" onClick={() => setEditing(true)}>
                    Keywords…
                </Button>
                <Button size="sm" variant="subtle" color="gray" onClick={onClear}>
                    Clear
                </Button>
            </Group>
            {editing && (
                <TagKeywordDialog
                    kind={kind}
                    tagIds={tagIds}
                    opened
                    onClose={() => setEditing(false)}
                />
            )}
        </Paper>
    );
};
