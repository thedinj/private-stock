"use client";

import Link from "next/link";
import { Alert, Group, Modal, Stack, Text, UnstyledButton } from "@mantine/core";

import type { CarriedKeyword, DescribedKind, TagScope } from "@private-stock/core";

import { CloseGlyph } from "@/components/media/Glyph";
import { ApiError } from "@/lib/api/client";
import { useCarriedKeywords, useChangeTagKeywords } from "@/lib/api/tagKeywords";
import { facetLabel, facetLabelPlural } from "@/lib/facetLabels";

import { ScopeLabel } from "./ScopeLabel";
import { TagNameInput } from "./TagNameInput";
import classes from "./TagKeywordEditor.module.scss";

/**
 * The keywords on a performer or a source, or on several (§6 "Keywords on performers and
 * sources"), and the two boxes that add to them: the library's, and your own. Every change is
 * saved as it is made, as an item's tags are.
 */

const SCOPES: TagScope[] = ["public", "private"];

const scopeOf = (keyword: CarriedKeyword): TagScope => (keyword.private ? "private" : "public");

interface TagKeywordEditorProps {
    kind: DescribedKind;
    tagIds: string[];
    keywords: CarriedKeyword[];
    /** The boxes to add with; without them, only the chips. */
    adding: boolean;
}

export const TagKeywordEditor: React.FC<TagKeywordEditorProps> = ({
    kind,
    tagIds,
    keywords,
    adding,
}) => {
    const change = useChangeTagKeywords();
    const several = tagIds.length > 1;

    const chips = (list: CarriedKeyword[]) =>
        list.length > 0 && (
            <Group gap={6}>
                {list.map((keyword) => (
                    <span
                        key={keyword.tagId}
                        className={classes.chip}
                        data-private={keyword.private || undefined}
                    >
                        <Link
                            href={`/tags/${encodeURIComponent(keyword.tagId)}`}
                            className={classes.name}
                            title={
                                keyword.private ? `${keyword.name} — only you see this` : undefined
                            }
                        >
                            {keyword.name}
                            {several && keyword.count < tagIds.length && (
                                <Text span size="xs" c="dimmed" ml={6}>
                                    {keyword.count} of {tagIds.length}
                                </Text>
                            )}
                            {keyword.private && !adding && (
                                <Text span size="xs" c="dimmed" ml={6}>
                                    yours
                                </Text>
                            )}
                        </Link>
                        <UnstyledButton
                            className={classes.remove}
                            aria-label={`Remove ${keyword.name}`}
                            disabled={change.isPending}
                            onClick={() =>
                                change.mutate({
                                    tagIds,
                                    names: [keyword.name],
                                    scope: scopeOf(keyword),
                                    mode: "remove",
                                })
                            }
                        >
                            <CloseGlyph size={10} />
                        </UnstyledButton>
                    </span>
                ))}
            </Group>
        );

    return (
        <Stack gap="sm">
            {adding ? (
                <div className={classes.boxes}>
                    {SCOPES.map((scope) => {
                        const mine = keywords.filter((keyword) => scopeOf(keyword) === scope);

                        return (
                            <Stack key={scope} gap={6}>
                                <ScopeLabel scope={scope} />
                                {chips(mine)}
                                <TagNameInput
                                    kind="tag"
                                    on={kind}
                                    scope={scope}
                                    value={[]}
                                    present={mine
                                        .filter((keyword) => keyword.count === tagIds.length)
                                        .map((keyword) => keyword.name)}
                                    onChange={(names) =>
                                        names.length > 0 &&
                                        change.mutate({ tagIds, names, scope, mode: "add" })
                                    }
                                    placeholder="Add a keyword"
                                    aria-label={`Add a ${scope === "public" ? "shared" : "private"} keyword`}
                                />
                            </Stack>
                        );
                    })}
                </div>
            ) : (
                chips(keywords)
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
