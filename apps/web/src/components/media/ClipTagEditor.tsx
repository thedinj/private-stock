"use client";

import { Group, Stack, Text } from "@mantine/core";

import { clipTagKinds, type ClipTag } from "@private-stock/core";

import { useClipFacetTags } from "@/lib/api/itemTags";
import { facetLabelPlural } from "@/lib/facetLabels";
import { ItemTagChip } from "@/components/tags/ItemTagChip";
import { TagNameInput } from "@/components/tags/TagNameInput";

/**
 * Tagging one clip (§14d "Tagging clips").
 *
 * The item page's boxes, cut down: performer and keyword only, and no "by whom" line or
 * suggestion badge -- a clip's tags are written by its owner and read by nobody else. Each chip
 * saves as it is added, queued like the item's (`itemTags.ts`).
 */

interface ClipFacetBoxProps {
    clipId: string;
    mediaId: string;
    kind: string;
    values: ClipTag[];
}

const ClipFacetBox: React.FC<ClipFacetBoxProps> = ({ clipId, mediaId, kind, values }) => {
    const { chips, add, remove, error } = useClipFacetTags(clipId, mediaId, kind, values);
    const plural = facetLabelPlural(kind).toLowerCase();

    return (
        <Stack gap={4}>
            <TagNameInput
                kind={kind}
                value={[]}
                present={chips.map((chip) => chip.name)}
                placeholder={`Add ${plural}…`}
                onChange={(next) => next.forEach(add)}
                error={error ?? undefined}
            />
            {chips.length > 0 && (
                <Group gap={6} wrap="wrap" mt={4}>
                    {chips.map((chip) => (
                        <ItemTagChip
                            key={chip.tagId ?? chip.name}
                            chip={chip}
                            kind={kind}
                            onRemove={remove}
                        />
                    ))}
                </Group>
            )}
        </Stack>
    );
};

interface ClipTagEditorProps {
    clipId: string;
    mediaId: string;
    tags: ClipTag[];
}

export const ClipTagEditor: React.FC<ClipTagEditorProps> = ({ clipId, mediaId, tags }) => (
    <Stack gap="sm">
        {clipTagKinds.map((kind) => (
            <Stack key={kind} gap={4}>
                <Text size="sm" fw={500}>
                    {facetLabelPlural(kind)}
                </Text>
                <ClipFacetBox
                    clipId={clipId}
                    mediaId={mediaId}
                    kind={kind}
                    values={tags.filter((tag) => tag.kind === kind)}
                />
            </Stack>
        ))}
        <Text size="xs" c="dimmed">
            Clip tags are only visible to you.
        </Text>
    </Stack>
);
