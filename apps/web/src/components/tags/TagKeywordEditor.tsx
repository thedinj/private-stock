"use client";

import Link from "next/link";
import { Alert, Group, Modal, Stack, Text, UnstyledButton } from "@mantine/core";

import type { CarriedKeyword, DescribedKind } from "@private-stock/core";

import { CloseGlyph } from "@/components/media/Glyph";
import { ApiError } from "@/lib/api/client";
import { useCarriedKeywords, useChangeTagKeywords } from "@/lib/api/tagKeywords";
import { facetLabel, facetLabelPlural } from "@/lib/facetLabels";

import { SharedMark } from "./SharedMark";
import { TagNameInput } from "./TagNameInput";
import classes from "./TagKeywordEditor.module.scss";

/**
 * The keywords on a performer or a source, or on several (§6 "Keywords on performers and
 * sources"), and the box that adds to them. Every change is
 * saved as it is made, as an item's tags are.
 */

interface TagKeywordEditorProps {
    kind: DescribedKind;
    tagIds: string[];
    keywords: CarriedKeyword[];
    /** The box to add with; without it, only the chips. */
    adding: boolean;
    /** Puts the cursor in the box as it opens, where a press asked for it. */
    autoFocus?: boolean;
}

export const TagKeywordEditor: React.FC<TagKeywordEditorProps> = ({
    kind,
    tagIds,
    keywords,
    adding,
    autoFocus,
}) => {
    const change = useChangeTagKeywords();
    const several = tagIds.length > 1;

    return (
        <Stack gap="sm">
            {keywords.length > 0 && (
                <Group gap={6}>
                    {keywords.map((keyword) => (
                        <span key={keyword.tagId} className={classes.chip}>
                            <Link
                                href={`/tags/${encodeURIComponent(keyword.tagId)}`}
                                className={classes.name}
                            >
                                <span>{keyword.name}</span>
                                <SharedMark kind="tag" isPrivate={keyword.private} />
                                {several && keyword.count < tagIds.length && (
                                    <Text span size="xs" c="dimmed">
                                        {keyword.count} of {tagIds.length}
                                    </Text>
                                )}
                            </Link>
                            <UnstyledButton
                                className={classes.remove}
                                aria-label={`Remove ${keyword.name}`}
                                disabled={change.isPending}
                                onClick={() =>
                                    change.mutate({
                                        mode: "remove",
                                        tagIds,
                                        keywordIds: [keyword.tagId],
                                    })
                                }
                            >
                                <CloseGlyph size={10} />
                            </UnstyledButton>
                        </span>
                    ))}
                </Group>
            )}

            {adding && (
                <div className={classes.box}>
                    <TagNameInput
                        kind="tag"
                        on={kind}
                        value={[]}
                        present={keywords
                            .filter((keyword) => keyword.count === tagIds.length)
                            .map((keyword) => keyword.name)}
                        onChange={(names) =>
                            names.length > 0 && change.mutate({ mode: "add", tagIds, names })
                        }
                        placeholder="Add a keyword"
                        aria-label="Add a keyword"
                        autoFocus={autoFocus}
                    />
                </div>
            )}

            {change.error && (
                <Alert color="oxblood" variant="light">
                    {change.error instanceof ApiError
                        ? change.error.message
                        : "That was not saved. Try again."}
                </Alert>
            )}
        </Stack>
    );
};

/** The same, over a list: one performer's from their menu, or everybody ticked in the table. */
export const TagKeywordDialog: React.FC<{
    kind: DescribedKind;
    tagIds: string[];
    /** Who it is for, where that is one. */
    name?: string;
    opened: boolean;
    onClose: () => void;
}> = ({ kind, tagIds, name, opened, onClose }) => {
    const { data } = useCarriedKeywords(opened ? tagIds : []);
    const label = tagIds.length === 1 ? facetLabel(kind) : facetLabelPlural(kind);

    return (
        <Modal
            opened={opened}
            onClose={onClose}
            title={`Keywords on ${name ?? `${tagIds.length} ${label.toLowerCase()}`}`}
            size="lg"
            centered
        >
            <TagKeywordEditor kind={kind} tagIds={tagIds} keywords={data?.keywords ?? []} adding />
        </Modal>
    );
};
