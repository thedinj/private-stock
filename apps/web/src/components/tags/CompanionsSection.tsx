"use client";

import { useState } from "react";
import Link from "next/link";
import { Box, Button, Group, Skeleton, Text } from "@mantine/core";

import {
    COMPANION_STRIPS,
    type CompanionFacet,
    type TagCompanion,
    type TagCompanionsResponse,
} from "@private-stock/core";

import { LoadFailed } from "@/components/LoadFailed";
import { SectionHead, ShelfTiles } from "@/components/library/LibraryRoom";
import { useTagCompanions } from "@/lib/api/tags";
import { facetLabelPlural } from "@/lib/facetLabels";
import { useNearViewport } from "@/lib/useNearViewport";

import { CompanionRow } from "./CompanionRow";
import { dayCompanion } from "./dayCompanion";
import { TagKindGlyph } from "./TagKindGlyph";
import { TagPeek } from "./TagPeek";
import classes from "./CompanionsSection.module.scss";
import rowClasses from "@/components/browse/FilmstripRow.module.scss";

/**
 * What else is on a tag's items, laid out for the kind of tag it is (§6 "Found with"), fetched
 * on its own and only when it is nearly in view (§20).
 *
 * The relationship is not the same in every direction, so neither is the page:
 *
 * - **A performer's**: "Appears with", the people they share items with, as strips; "From", their
 *   sources, one quiet line -- where they work, not who they work with; "Often tagged", their
 *   keywords, one shelf at a time of the items carrying both.
 * - **A source's**: "Regulars", the people most often there, as portraits; "Mostly here", the
 *   people most of whose items are from there; "Known for", its keywords as a performer's.
 * - **A keyword's** (and any other facet's): "Most known for it", the people it is the largest
 *   share of; "Where it comes from", sources by the same share; "Goes with", keywords that turn
 *   up with it, each a grid of both.
 *
 * Any other facet found gets a line of names under its own heading. The server ranks and samples
 * (`companionPlan`); this only draws.
 *
 * Under the shelves rather than above them: the tag's own items are what the page is for, and
 * what they appear with is the next question, not the first.
 */

/** Placeholder rows while the answer is on its way, so the section does not grow from nothing. */
const PLACEHOLDER_ROWS = 3;

/** On a source's page, a person counts as "mostly here" at this share of their items and up. */
const MOSTLY_HERE = 0.5;

interface CompanionsSectionProps {
    /** The tag whose page this is. */
    tagId: string;
    /** Its facet, which decides what the page asks of each other facet. */
    kind: string;
    /** The profile's seed, so the strips stay put for the visit. */
    seed: number;
    /**
     * The items on the page's shelves, where the day has a "With …" shelf: its companion is left
     * out here, since the shelf already shows what they share.
     */
    shelved: ReadonlySet<string> | null;
}

/** The grid of every item carrying both tags. */
const togetherHref = (tagId: string, otherId: string): string =>
    `/?${new URLSearchParams({ view: "grid", tags: `${tagId},${otherId}` }).toString()}`;

const number = (value: number): string => value.toLocaleString();

/** "9 of 11", where the companion was ranked by share; else how many in common. */
const figure = (companion: TagCompanion): string =>
    companion.total === null
        ? number(companion.shared)
        : `${number(companion.shared)} of ${number(companion.total)}`;

/** A row's shape with nothing in it yet: the name, the strip, the link, at their real sizes. */
const PlaceholderRow: React.FC = () => (
    <Box className={rowClasses.row} aria-hidden>
        <Box className={rowClasses.label}>
            <Skeleton height={20} width="70%" radius="xs" />
            <Skeleton height={12} width="40%" radius="xs" mt={6} />
        </Box>
        <Box className={rowClasses.strip}>
            {Array.from({ length: COMPANION_STRIPS }, (_, index) => (
                <Box key={index} className={rowClasses.frame}>
                    <Skeleton height="100%" radius="xs" />
                </Box>
            ))}
        </Box>
        <Box className={rowClasses.actions}>
            {/* The height of "See all →" with its thumb-sized padding. */}
            <Skeleton height={20} width={56} radius="xs" my={12} />
        </Box>
    </Box>
);

/**
 * Names in a line, each opening the grid of what it shares with this tag; a long press or a
 * settled pointer gives its card, which leads to its own page.
 */
const NameLine: React.FC<{
    title: string;
    note?: string;
    tagId: string;
    companions: TagCompanion[];
}> = ({ title, note, tagId, companions }) => {
    if (companions.length === 0) return null;

    return (
        <Box>
            <SectionHead title={title} note={note} />
            <Group gap="xs" wrap="wrap">
                {companions.map((companion) => (
                    <TagPeek key={companion.tagId} tagId={companion.tagId}>
                        <Button
                            component={Link}
                            href={togetherHref(tagId, companion.tagId)}
                            variant="default"
                            radius="xl"
                            size="sm"
                            rightSection={
                                <Text span size="xs" c="dimmed">
                                    {figure(companion)}
                                </Text>
                            }
                        >
                            {companion.name}
                        </Button>
                    </TagPeek>
                ))}
            </Group>
        </Box>
    );
};

/** People as portraits, each opening their page: who is there, rather than what they share. */
const PortraitRow: React.FC<{
    title: string;
    note?: string;
    seed: number;
    companions: TagCompanion[];
}> = ({ title, note, seed, companions }) => {
    if (companions.length === 0) return null;

    return (
        <Box>
            <SectionHead title={title} note={note} />
            <Box className={classes.portraits}>
                {companions.map((companion) => (
                    <TagPeek key={companion.tagId} tagId={companion.tagId}>
                        <Link
                            href={`/tags/${companion.tagId}?seed=${seed}`}
                            className={classes.portrait}
                        >
                            <Box className={classes.face}>
                                {companion.picture ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        src={companion.picture.smallUrl}
                                        alt=""
                                        loading="lazy"
                                        decoding="async"
                                    />
                                ) : (
                                    <TagKindGlyph kind={companion.kind} />
                                )}
                            </Box>
                            <Text className={classes.portraitName} lineClamp={2}>
                                {companion.name}
                            </Text>
                            <Text size="xs" c="dimmed">
                                {figure(companion)}
                            </Text>
                        </Link>
                    </TagPeek>
                ))}
            </Box>
        </Box>
    );
};

/**
 * Keywords as a row of choices over one shelf: the items carrying both this tag and the one
 * chosen, the most shared first. One shelf rather than a strip each, so six keywords are not
 * fifty thumbnails.
 */
const KeywordShelf: React.FC<{ title: string; tagId: string; companions: TagCompanion[] }> = ({
    title,
    tagId,
    companions,
}) => {
    const withItems = companions.filter((companion) => companion.strip.length > 0);
    const [chosenId, setChosenId] = useState<string | null>(null);
    const chosen =
        withItems.find((companion) => companion.tagId === chosenId) ?? withItems[0] ?? null;

    if (!chosen) return null;

    return (
        <Box>
            <SectionHead
                title={`${title}: ${chosen.name}`}
                note={`${number(chosen.shared)} together`}
                href={togetherHref(tagId, chosen.tagId)}
            />
            <Group gap="xs" wrap="wrap" mb="sm" role="group" aria-label={title}>
                {withItems.map((companion) => {
                    const pressed = companion.tagId === chosen.tagId;

                    return (
                        <Button
                            key={companion.tagId}
                            variant={pressed ? "light" : "default"}
                            color="brass"
                            radius="xl"
                            size="sm"
                            aria-pressed={pressed}
                            onClick={() => setChosenId(companion.tagId)}
                            rightSection={
                                <Text span size="xs" c="dimmed">
                                    {number(companion.shared)}
                                </Text>
                            }
                        >
                            {companion.name}
                        </Button>
                    );
                })}
            </Group>
            {/* Keyed, so a new choice lays its own tiles out rather than animating the last. */}
            <ShelfTiles key={chosen.tagId} items={chosen.strip} />
        </Box>
    );
};

/** "Appears with": the people with a strip as rows, the rest as names leading to their pages. */
const AppearsWith: React.FC<{
    tagId: string;
    seed: number;
    companions: TagCompanion[];
}> = ({ tagId, seed, companions }) => {
    if (companions.length === 0) return null;

    // The server sampled strips for the first few; with the shelf's companion left out, one of
    // the names after them may move up without one, so the split is by strip, not by place.
    const rows = companions.filter((companion) => companion.strip.length > 0);
    const names = companions.filter((companion) => companion.strip.length === 0);
    const pictureSlot = rows.some((other) => other.picture !== null);

    return (
        <Box>
            <SectionHead title="Appears with" />
            {rows.map((companion) => (
                <CompanionRow
                    key={companion.tagId}
                    tagId={tagId}
                    companion={companion}
                    seed={seed}
                    // Names in line, once any of these has a portrait (§6 "A tag's picture").
                    pictureSlot={pictureSlot}
                />
            ))}
            {names.length > 0 && (
                <Group gap="xs" wrap="wrap" mt="md">
                    {names.map((companion) => (
                        <Button
                            key={companion.tagId}
                            component={Link}
                            href={`/tags/${companion.tagId}?seed=${seed}`}
                            variant="default"
                            radius="xl"
                            size="sm"
                            rightSection={
                                <Text span size="xs" c="dimmed">
                                    {number(companion.shared)}
                                </Text>
                            }
                        >
                            {companion.name}
                        </Button>
                    ))}
                </Group>
            )}
        </Box>
    );
};

/** The sections for one page, in its order. */
const Sections: React.FC<{
    tagId: string;
    kind: string;
    seed: number;
    data: TagCompanionsResponse;
    onShelf: string | null;
}> = ({ tagId, kind, seed, data, onShelf }) => {
    const facet = (facetKind: string): CompanionFacet => {
        const found = data.facets.find((each) => each.kind === facetKind);

        return found ?? { kind: facetKind, mostShared: [], mostOf: [] };
    };
    const people = facet("performer");
    const sources = facet("source");
    const keywords = facet("tag");
    // Facets the page has no special place for: a line each, under their own name.
    const shown = new Set(["performer", "source", "tag", kind]);
    const others = data.facets
        .filter((each) => !shown.has(each.kind))
        .map((each) => (
            <NameLine
                key={each.kind}
                title={facetLabelPlural(each.kind)}
                tagId={tagId}
                companions={each.mostShared}
            />
        ));

    if (kind === "performer") {
        return (
            <>
                <AppearsWith
                    tagId={tagId}
                    seed={seed}
                    companions={people.mostShared.filter((each) => each.tagId !== onShelf)}
                />
                <NameLine title="From" tagId={tagId} companions={sources.mostShared} />
                <KeywordShelf title="Often tagged" tagId={tagId} companions={keywords.mostShared} />
                {others}
            </>
        );
    }

    if (kind === "source") {
        const regulars = people.mostShared;
        const regularIds = new Set(regulars.map((each) => each.tagId));
        const mostlyHere = people.mostOf.filter(
            (each) =>
                !regularIds.has(each.tagId) &&
                each.total !== null &&
                each.shared / each.total >= MOSTLY_HERE
        );

        return (
            <>
                <PortraitRow title="Regulars" seed={seed} companions={regulars} />
                <PortraitRow
                    title="Mostly here"
                    note="most of their items are from here"
                    seed={seed}
                    companions={mostlyHere}
                />
                <KeywordShelf title="Known for" tagId={tagId} companions={keywords.mostShared} />
                {others}
            </>
        );
    }

    // A keyword's page, and any other facet's: who and where it is most a part of.
    return (
        <>
            <PortraitRow
                title="Most known for it"
                note="by share of their items"
                seed={seed}
                companions={people.mostOf}
            />
            <NameLine
                title="Where it comes from"
                note="by share of their items"
                tagId={tagId}
                companions={sources.mostOf}
            />
            <NameLine title="Goes with" tagId={tagId} companions={facet(kind).mostShared} />
            {kind !== "tag" && (
                <NameLine
                    title={facetLabelPlural("tag")}
                    tagId={tagId}
                    companions={keywords.mostShared}
                />
            )}
            {others}
        </>
    );
};

/** The first heading a page shows, for its placeholder. */
const firstTitle = (kind: string): string =>
    kind === "performer" ? "Appears with" : kind === "source" ? "Regulars" : "Most known for it";

export const CompanionsSection: React.FC<CompanionsSectionProps> = ({
    tagId,
    kind,
    seed,
    shelved,
}) => {
    const { ref, near } = useNearViewport<HTMLDivElement>();
    const { data, error, refetch } = useTagCompanions(tagId, seed, near);

    if (error) {
        return (
            <Box>
                <SectionHead title={firstTitle(kind)} />
                <LoadFailed
                    error={error}
                    what="what it is found with"
                    onRetry={() => void refetch()}
                />
            </Box>
        );
    }

    if (!data) {
        return (
            <Box ref={ref} aria-busy>
                <SectionHead title={firstTitle(kind)} />
                {Array.from({ length: PLACEHOLDER_ROWS }, (_, index) => (
                    <PlaceholderRow key={index} />
                ))}
            </Box>
        );
    }

    const onShelf = (shelved && dayCompanion(data, seed, shelved)?.companion.tagId) ?? null;

    return (
        <Box className={classes.sections}>
            <Sections tagId={tagId} kind={kind} seed={seed} data={data} onShelf={onShelf} />
        </Box>
    );
};
