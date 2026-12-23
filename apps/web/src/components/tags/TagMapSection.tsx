"use client";

import { Center, Loader, Stack, Text, Title } from "@mantine/core";

import type { TagMapQuery } from "@private-stock/core";

import { LoadFailed } from "@/components/LoadFailed";
import { useTagMap } from "@/lib/api/tags";
import { settling } from "@/lib/settling";
import type { TagBrowseView } from "@/lib/tagBrowseView";

import { TagMap } from "./TagMap";

/**
 * One system's tags of one facet as a map (§6 "Tags: five views"), the map view's counterpart of
 * `TagBrowseList`: the same heading and count, and the same words for an empty answer.
 */

interface TagMapSectionProps {
    filters: TagMapQuery;
    seed: number;
    onChange: (patch: Partial<TagBrowseView>) => void;
    filtered: boolean;
    heading?: string;
    empty: string | null;
}

export const TagMapSection: React.FC<TagMapSectionProps> = ({
    filters,
    seed,
    onChange,
    filtered,
    heading,
    empty,
}) => {
    const query = useTagMap(filters);

    if (query.error) {
        return <LoadFailed error={query.error} onRetry={() => void query.refetch()} />;
    }

    const data = query.data;

    if (!query.isLoading && data?.unfiltered === 0 && empty === null) {
        return null;
    }

    const settled = settling(query.isPlaceholderData);

    return (
        <Stack gap={0}>
            {heading && (
                <Title order={3} mb={4} data-beside-filters>
                    {heading}
                </Title>
            )}
            {data && data.unfiltered > 0 && (
                <Text size="sm" c="dimmed" mb="xs" data-beside-filters>
                    {data.total === data.unfiltered
                        ? data.total.toLocaleString()
                        : `${data.total.toLocaleString()} of ${data.unfiltered.toLocaleString()}`}
                </Text>
            )}

            {query.isLoading || !data ? (
                <Center h={160}>
                    <Loader size="sm" color="brass" />
                </Center>
            ) : data.points.length === 0 ? (
                <Text size="sm" c="dimmed" py="md" data-beside-filters>
                    {data.unfiltered === 0
                        ? empty
                        : filters.search && !filtered
                          ? "Nothing by that name."
                          : "Nothing here matches these filters."}
                </Text>
            ) : (
                <Stack gap={0} {...settled} data-under-filters>
                    <TagMap
                        points={data.points}
                        total={data.total}
                        seed={seed}
                        onChange={onChange}
                    />
                </Stack>
            )}
        </Stack>
    );
};
