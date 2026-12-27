"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Box, Button, Center, Group, Loader, Stack, Tabs, Text } from "@mantine/core";

import { reviewMedia, suggestionViewSchema } from "@private-stock/core";

import { LoadFailed } from "@/components/LoadFailed";
import { PerformerFacesTab } from "@/components/faces/PerformerFacesTab";
import { PerformerSuggestions, SuggestionViewControl } from "@/components/faces/SuggestionsSheet";
import { ReadOnScreen } from "@/components/ocr/ReadOnScreen";
import { SectionHead } from "@/components/library/LibraryRoom";
import { ReviewKindFilter } from "@/components/review/ReviewKindFilter";
import { PagePlate } from "@/components/shell/PagePlate";
import { useAuth } from "@/lib/api/AuthProvider";
import { useTagProfile, useUntaggedCount } from "@/lib/api/tags";
import { roomRuns } from "@/lib/activeDomain";
import { facetLabel } from "@/lib/facetLabels";
import { untaggedMentionsHref } from "@/lib/libraryQuery";
import { defineView, enumField, useUrlView } from "@/lib/urlView";
import { useTagSeed } from "@/lib/useTagSeed";

/**
 * One tag's organising, apart from its page (§6 "Tags", §5f "Starting from the performer").
 *
 * The tag's page is for browsing it; finding more of it is here. For a library performer, to an
 * administrator, two tabs:
 *
 * - **To check**: everything that says an untagged item is them. Their Suggestions (§5f
 *   "Suggestions"), a card for each person in each item that looks clearly like them — a face and
 *   their name together are among them, at a lower line — and, when there are any, one line for
 *   the files only their name points to, handed to the grid. (Until 2026-10-10, "Likely" listed
 *   items where a face of theirs and their name agreed; Suggestions does that now.)
 * - **Faces**: who is confirmed as them, their own items with nobody confirmed yet, and who was
 *   ruled out — each correctable (§5f "Their faces").
 * - **Read on screen**: the text that names them, corrections first, each correctable and
 *   undoable (§5d "Putting a mistake right"), in a room that reads screens.
 *
 * A library source gets Read on screen too, in such a room. Everything else -- a keyword, a
 * private tag, or anybody but an administrator -- has only the grid hand-off, "Find untagged".
 */

const FindUntagged: React.FC<{ tagId: string; name: string }> = ({ tagId, name }) => (
    <Box>
        <SectionHead title="Find untagged" />
        <Stack gap="sm" align="flex-start">
            <Text size="sm" c="dimmed">
                Files that name {name} but are not tagged with it, in the library grid, where they
                can be ticked and tagged.
            </Text>
            <Button
                component={Link}
                href={untaggedMentionsHref(tagId)}
                prefetch={false}
                variant="light"
                color="brass"
                h={44}
            >
                Find untagged
            </Button>
        </Stack>
    </Box>
);

/**
 * A performer's way to the same grid: one line, and only when there is something in it. Their
 * names tag by themselves (§5d "Tagging from a name, by itself"), so what is left is a few short
 * names, and usually nothing.
 */
const NamedUntagged: React.FC<{ tagId: string; name: string }> = ({ tagId, name }) => {
    const { data } = useUntaggedCount(tagId);

    if (!data || data.untagged === 0) return null;

    return (
        <Button
            component={Link}
            // Photos too: the count has them.
            href={untaggedMentionsHref(tagId, "all")}
            prefetch={false}
            variant="subtle"
            color="brass"
            h="auto"
            mih={44}
            px="xs"
            style={{ alignSelf: "flex-start" }}
            styles={{ label: { whiteSpace: "normal" } }}
        >
            {data.untagged === 1
                ? `1 untagged file names ${name} →`
                : `${data.untagged.toLocaleString()} untagged files name ${name} →`}
        </Button>
    );
};

const PerformerOrganise: React.FC<{ tagId: string; name: string; unnamed: boolean }> = ({
    tagId,
    name,
    unnamed,
}) => {
    const view = useMemo(
        () =>
            defineView(`/tags/${tagId}/organise`, {
                tab: enumField("tab", ["check", "face", "screen"], "check"),
                media: enumField("media", reviewMedia, "video"),
                show: enumField("show", suggestionViewSchema.options, "toReview"),
            }),
        [tagId]
    );
    const [state, apply] = useUrlView(view);
    // A room without faces or screens (§21) has no such tab, whatever the address says.
    const shown =
        (state.tab === "face" && !roomRuns("faces")) || (state.tab === "screen" && !roomRuns("ocr"))
            ? "check"
            : state.tab;

    return (
        <Tabs
            value={shown}
            onChange={(value) =>
                value && apply({ tab: value === "face" || value === "screen" ? value : "check" })
            }
            color="brass"
            keepMounted={false}
        >
            <Tabs.List mb="lg">
                <Tabs.Tab value="check">To check</Tabs.Tab>
                {roomRuns("faces") && <Tabs.Tab value="face">Faces</Tabs.Tab>}
                {roomRuns("ocr") && <Tabs.Tab value="screen">Read on screen</Tabs.Tab>}
            </Tabs.List>

            <Tabs.Panel value="check">
                <Stack gap="md">
                    {/* Above the list, whose save bar covers the foot of the page on a phone. No file
                        says a mystery performer's label (§6). */}
                    {!unnamed && <NamedUntagged tagId={tagId} name={name} />}
                    <Box>
                        <SectionHead title="Suggestions" />
                        <Stack gap="md">
                            <Group gap="sm" wrap="wrap">
                                <SuggestionViewControl
                                    value={state.show}
                                    onChange={(show) => apply({ show })}
                                />
                                <ReviewKindFilter
                                    value={state.media}
                                    onChange={(media) => apply({ media })}
                                />
                            </Group>
                            <PerformerSuggestions
                                key={`${state.media}:${state.show}`}
                                view={state.show}
                                tagId={tagId}
                                media={state.media}
                            />
                        </Stack>
                    </Box>
                </Stack>
            </Tabs.Panel>

            <Tabs.Panel value="face">
                <PerformerFacesTab tagId={tagId} name={name} />
            </Tabs.Panel>

            <Tabs.Panel value="screen">
                <ReadOnScreen tagId={tagId} tagName={name} />
            </Tabs.Panel>
        </Tabs>
    );
};

export const TagOrganise: React.FC<{ tagId: string }> = ({ tagId }) => {
    const { hasScope } = useAuth();
    // The tag's own page has usually just asked for this, under today's seed.
    const { seed } = useTagSeed();
    const { data, error, isLoading, refetch } = useTagProfile(tagId, seed);

    if (error) {
        return <LoadFailed error={error} what="this tag" onRetry={() => void refetch()} />;
    }

    if (isLoading || !data) {
        return (
            <Center h={320}>
                <Loader size="sm" color="brass" />
            </Center>
        );
    }

    const { tag } = data;
    const reviewsFaces = tag.kind === "performer" && !tag.private && hasScope("admin");
    const readsSource =
        tag.kind === "source" && !tag.private && hasScope("admin") && roomRuns("ocr");

    return (
        <Stack gap="lg">
            <PagePlate
                eyebrow={`Organise · ${facetLabel(tag.kind)}`}
                title={tag.name}
                back={{ href: `/tags/${tag.id}`, label: tag.name }}
            />

            {reviewsFaces ? (
                <PerformerOrganise tagId={tag.id} name={tag.name} unnamed={tag.unnamed === true} />
            ) : readsSource ? (
                <Stack gap={40}>
                    <Box>
                        <SectionHead title="Read on screen" />
                        <ReadOnScreen tagId={tag.id} tagName={tag.name} />
                    </Box>
                    <FindUntagged tagId={tag.id} name={tag.name} />
                </Stack>
            ) : (
                <FindUntagged tagId={tag.id} name={tag.name} />
            )}
        </Stack>
    );
};
