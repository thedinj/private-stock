"use client";

import { useState } from "react";
import { Badge, Box, Group, Stack, Text } from "@mantine/core";

import { tagKinds, type MediaTag } from "@private-stock/core";

import { useItemFacetTags } from "@/lib/api/itemTags";
import { facetLabelPlural } from "@/lib/facetLabels";
import { facetField, fieldKey, fieldTitle } from "@/lib/viewerKeys";
import { KeyTip } from "@/components/KeyTip";
import { SectionLabel } from "@/components/media/SectionLabel";
import { ItemTagChip, type ItemMoment, type TileFace } from "@/components/tags/ItemTagChip";
import { TagNameInput } from "@/components/tags/TagNameInput";

/**
 * Tagging one item (§5b).
 *
 * One control per facet, because "replace" has to mean something definite — a single box
 * holding every facet at once could not express "leave the studio alone", and the obvious
 * reading (absent means empty) would silently clear facets the form never showed.
 *
 * Names are submitted, not ids. The everyday action is typing a name that may or may not
 * exist yet, and making the client resolve that first turns one gesture into two round trips
 * and a race that two people adding the same performer would lose.
 *
 * **Each facet is its own section on the viewer (§14b)**, headed like Frames and Clips. They
 * share one mechanism, and the navigation already presents them as separate things —
 * Performers, Sources and Keywords each have a page of their own. Grouping them under one
 * "Tags" heading on the item was the only place the plumbing showed through.
 *
 * **One box a facet, keywords included (§6 "One keyword box").** A new keyword is yours alone
 * until you publish it, from its own menu, so nothing typed here can publish one by accident. A
 * shared keyword is marked, in the suggestions and on the item.
 */

interface TagEditorProps {
    mediaId: string;
    tags: MediaTag[];
    /** Facets drawn elsewhere on the page: the viewer's Performers (§5f "People in this item"). */
    except?: string[];
    /** The moment on screen, which a tag's menu offers as its picture (§6 "A tag's picture"). */
    moment?: ItemMoment;
}

/**
 * Facets offered for editing.
 *
 * The known list rather than the facets that happen to exist, so an empty library still
 * offers somewhere to put the first tag. A facet a scraper invented is still displayed if
 * the item carries it — it is merely not offered as a blank box.
 */
const editableFacets = (tags: MediaTag[]): string[] => {
    const extra = tags.map((tag) => tag.kind).filter((kind) => !tagKinds.includes(kind as never));

    return [...tagKinds, ...new Set(extra)];
};

/** Distinct names of whoever applied these, for the line over a box. */
const contributors = (values: MediaTag[]): string[] => [
    ...new Set(values.map((tag) => tag.addedBy).filter((name): name is string => Boolean(name))),
];

interface FacetBoxProps {
    mediaId: string;
    kind: string;
    values: MediaTag[];
    moment?: ItemMoment;
    /** Ask "Remove tag" or "Not them" on ×: a performer's. */
    removeChoice?: boolean;
    /** A tag's face in the item, for its tile. */
    faceFor?: (tagId: string) => TileFace | null;
    /** Before the box: what is asked first, ahead of typing a name. */
    lead?: React.ReactNode;
    /** After the chips: who else may be in it. */
    children?: React.ReactNode;
}

/**
 * One box, under a line.
 *
 * The line says who tagged it and whether any are suggestions. It is on every box, empty or not, and holds a line's height when it is empty.
 * It was drawn only where it had something in it, and then the first box of each section
 * started at a different height -- one line down where
 * somebody had tagged it, none where nobody had.
 */
export const FacetBox: React.FC<FacetBoxProps> = ({
    mediaId,
    kind,
    values,
    moment,
    removeChoice,
    faceFor,
    lead,
    children,
}) => {
    const { chips, add, remove, error } = useItemFacetTags(mediaId, kind, values);
    const pictures = new Map(values.map((tag) => [tag.tagId, tag.picture ?? null]));
    const pictureOf = (chip: (typeof chips)[number]) =>
        chip.tagId ? (pictures.get(chip.tagId) ?? null) : null;
    const faceOf = (chip: (typeof chips)[number]) =>
        chip.tagId && faceFor ? faceFor(chip.tagId) : null;
    // A tile where there is a picture of them or their face in the item, and a performer always
    // (§6 "A tag's picture"); a chip otherwise. Once one tag in the box is a tile, all of them
    // are -- a tag added a moment ago has no picture yet, and drawing it as a chip under the
    // tiles made it a different size from its neighbours until one arrived. The glyph holds the
    // picture's place meanwhile. Keywords are neither: slips a line high, since an item has any
    // number of them (`ItemTagChip`).
    const slips = kind === "tag";
    const hasCard = (chip: (typeof chips)[number]) =>
        kind === "performer" || pictureOf(chip) !== null || Boolean(faceOf(chip));
    const allCards = !slips && chips.some(hasCard);
    const cards = allCards ? chips : [];
    const plain = allCards ? [] : chips;

    // Both read the chips as drawn, not the item as last fetched: removing the only chip left
    // its author's name over an empty box until the page was reloaded.
    const shown = values.filter((tag) => chips.some((chip) => chip.tagId === tag.tagId));
    const suggested = chips.some((chip) => chip.source === "ai");
    // Who applied them, of the library's tags only. A private tag has one possible author and
    // naming them would be telling somebody their own name (§6). Shown for a single author
    // rather than a list: the useful question is "who has been tagging this", not a census.
    const who = contributors(shown.filter((tag) => !tag.private));
    const plural = facetLabelPlural(kind).toLowerCase();

    /**
     * The key that jumps here from anywhere on the viewer, and the way back out (§14 "Hotkeys").
     *
     * The page finds the box by `data-viewer-field`, so the key needs no ref threaded down
     * through the sections. Escape on a half-typed name clears it -- a blur would add it, since
     * the box accepts what was typed when it loses focus -- and Escape on an empty box leaves,
     * which hands the keys back to the player: they listen on the document, so nothing has to
     * take focus for `d` to work again.
     */
    const field = facetField(kind);
    const [search, setSearch] = useState("");

    const onEscape = (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (event.key !== "Escape" || !(event.target instanceof HTMLInputElement)) return;

        event.preventDefault();

        if (search !== "") setSearch("");
        else event.target.blur();
    };

    const input = (
        <TagNameInput
            kind={kind}
            value={[]}
            present={chips.map((chip) => chip.name)}
            placeholder={`Add ${plural}…`}
            onChange={(next) => next.forEach(add)}
            searchValue={search}
            onSearchChange={setSearch}
            error={error ?? undefined}
            data-viewer-field={field ?? undefined}
        />
    );

    return (
        <Stack gap={4}>
            <Group
                gap={6}
                align="center"
                wrap="nowrap"
                mih="calc(var(--mantine-font-size-sm) * var(--mantine-line-height-sm))"
            >
                {suggested && (
                    // A suggestion has to be visibly a suggestion, or phase 10 quietly
                    // becomes indistinguishable from what a person actually asserted.
                    <Badge size="xs" variant="light" color="gray">
                        includes suggestions
                    </Badge>
                )}
                {/* One line, however many people have tagged it: a name that wrapped would
                    push this box down out of line with its neighbours. */}
                {/* "by", because a bare name in small grey type over a box read as a sub-label
                    rather than as who had done the tagging. */}
                {who.length > 0 && (
                    <Text size="xs" c="dimmed" truncate title={`Added by ${who.join(", ")}`}>
                        by {who.join(", ")}
                    </Text>
                )}
            </Group>

            {lead}

            {/* Always empty: Enter adds what was typed as a chip below and clears the box for
                the next one. The chips live outside it so that each can be a link.

                Box first, chips under it. With the chips above, every box sat as low as its
                facet had rows of chips -- out of line with its neighbours -- and the first chip
                pushed the box being typed in down under the caret. */}
            {field ? (
                <KeyTip
                    label={`${fieldTitle(field, facetLabelPlural)}, from anywhere on the page. Esc to leave`}
                    keys={fieldKey(field)}
                >
                    <Box onKeyDownCapture={onEscape}>{input}</Box>
                </KeyTip>
            ) : (
                input
            )}

            {/* Tiles where any tag here has a picture, chips where none does (§6 "A tag's
                picture"): never chips standing beside tiles ten times their height. */}
            {cards.length > 0 && (
                <Group gap={12} wrap="wrap" mt={4} align="flex-start">
                    {cards.map((chip) => (
                        <ItemTagChip
                            key={chip.tagId ?? chip.name}
                            chip={chip}
                            onRemove={remove}
                            removeChoice={removeChoice}
                            kind={kind}
                            picture={pictureOf(chip)}
                            face={faceOf(chip)}
                            card
                            moment={moment}
                        />
                    ))}
                </Group>
            )}

            {plain.length > 0 && (
                <Group gap={6} wrap="wrap" mt={4}>
                    {plain.map((chip) => (
                        <ItemTagChip
                            key={chip.tagId ?? chip.name}
                            chip={chip}
                            onRemove={remove}
                            removeChoice={removeChoice}
                            kind={kind}
                            picture={slips ? pictureOf(chip) : null}
                            slip={slips}
                            moment={moment}
                        />
                    ))}
                </Group>
            )}

            {children}
        </Stack>
    );
};

interface FacetSectionProps {
    mediaId: string;
    kind: string;
    tags: MediaTag[];
    moment?: ItemMoment;
}

/** One facet, under its own heading. */
const FacetSection: React.FC<FacetSectionProps> = ({ mediaId, kind, tags, moment }) => (
    // Named for the page's grid, which gives keywords more room than the rest.
    <Stack gap="xs" data-facet={kind}>
        <SectionLabel>{facetLabelPlural(kind)}</SectionLabel>
        <FacetBox
            mediaId={mediaId}
            kind={kind}
            values={tags.filter((tag) => tag.kind === kind)}
            moment={moment}
        />
    </Stack>
);

/**
 * Every facet's section, as siblings rather than wrapped in one.
 *
 * A fragment on purpose: the caller lays them out beside the note, and a wrapper here would
 * make the facets one cell of that layout — the single "Tags" block this replaced.
 */
export const TagEditor: React.FC<TagEditorProps> = ({ mediaId, tags, except, moment }) => (
    <>
        {editableFacets(tags)
            .filter((kind) => !except?.includes(kind))
            .map((kind) => (
                <FacetSection
                    key={kind}
                    mediaId={mediaId}
                    kind={kind}
                    tags={tags}
                    moment={moment}
                />
            ))}
    </>
);
