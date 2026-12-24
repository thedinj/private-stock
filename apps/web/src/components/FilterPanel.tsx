"use client";

import { useMemo, useState } from "react";
import { Button, Group, Rating, SegmentedControl, Stack, Switch, Text } from "@mantine/core";

import {
    BITRATE_BANDS,
    DURATION_BANDS,
    FPS_BANDS,
    RESOLUTION_BANDS,
    SIZE_BANDS,
    allowsPrivate,
    tagKinds,
    type TagScope,
} from "@private-stock/core";

import {
    facetParams,
    useFilterNames,
    useLibraryFacets,
    useRecordTagPick,
    useTagNames,
} from "@/lib/api/facets";
import { useLibraryStats } from "@/lib/api/libraries";
import { useReviewPasses } from "@/lib/api/reviewPasses";
import { describeGroup, describeRating } from "@/lib/filterWords";
import {
    DATE_AXES,
    MEASURES,
    NOT_SEEN_FOR_CHOICES,
    NOT_SEEN_FOR_SHORT,
    clearFilters,
    fileFilterGroups,
    hasClearableFilters,
    hasLook,
    isDateSet,
    reviewFilterState,
    withDateRange,
    keywordReach,
    withMeasure,
    withReviewFilter,
    type FileFilterRow,
    type LibraryView,
    type Measure,
    type OrientationFilter,
} from "@/lib/libraryQuery";
import { roomRuns } from "@/lib/activeDomain";
import { carrierWords, facetLabel, facetLabelPlural } from "@/lib/facetLabels";
import {
    CARRIED_CHIPS,
    keywordChips,
    keywordsOnCarriers,
    type KeywordChip,
} from "@/lib/keywordChips";
import { useHonoredTags } from "@/lib/api/tags";
import { markChipState, nextMark } from "@/lib/markChip";
import {
    advancedGroups,
    chipState,
    countRange,
    cycleChip,
    facetMode,
    cycleFavorites,
    cycleNone,
    favoritesState,
    noneState,
    setCount,
    setFacetMode,
    withPicks,
    type ChipState,
    type FacetMode,
} from "@/lib/tagLogic";
import { NobodyGlyph, SomebodyGlyph } from "@/components/media/Glyph";
import { LookSection } from "@/components/library/LookSection";
import { FacetFind } from "@/components/library/FacetFind";
import { ScopeLabel } from "@/components/tags/ScopeLabel";
import { ChoiceFilter } from "@/components/library/ChoiceFilter";
import { FilterRow } from "@/components/library/FilterRow";
import { RangeFilter } from "@/components/library/RangeFilter";
import { TagCountFilter } from "@/components/library/TagCountFilter";
import { DateFilter } from "@/components/library/DateFilter";
import { SectionHeading } from "@/components/library/SectionHeading";
import { MarkLabel } from "@/components/library/MarkLabel";
import { TriChip } from "@/components/library/TriChip";
import { useKeywordsInUse } from "@/lib/api/tagKeywords";
import { AdvancedFilterModal } from "@/components/library/AdvancedFilterModal";

import classes from "./FilterPanel.module.scss";

/**
 * Faceted filtering (§5c, §14, §20).
 *
 * **The values are the vocabulary; the numbers are the filter.** Which chips exist does not
 * depend on the size of the library, so a keyword applied to one video appears the moment it
 * is applied. What each chip holds is counted against the *current* filter and is exact, so a
 * value that would dead-end says `(0)` rather than being found out by clicking.
 *
 * The two were one question until they could not be: values were discovered by scanning the
 * filtered library, which is proportional to the library, so the scan stopped at a sample and
 * the list quietly became a guess.
 *
 * **The sections are the point (§14e).** What you decided about an item, what the file
 * measurably is, and what it has been called are different kinds of question, and a single
 * column of switches makes them look like one. They also behave differently in ways somebody
 * has to be able to predict: your marks resolve against whoever is looking, the file is a fact
 * that reads the same for everybody, and each facet after them is a vocabulary that grows.
 *
 * Measurements that cannot apply are absent rather than disabled -- there is no duration to
 * ask about in a library of photographs -- and setting one that only videos can answer moves
 * the Kind control rather than silently emptying the grid.
 *
 * The cost is one extra request per filter change, and it is proportional to how much has
 * been tagged rather than to how much there is: the counts are asked of the chips about to be
 * drawn, one indexed lookup per assignment. That is the difference between a filter people
 * trust and one they stop using after it lies to them twice.
 */

interface FilterPanelProps {
    view: LibraryView;
    onChange: (next: LibraryView) => void;
    /**
     * The view the grid is showing, when `view` runs ahead of it: the panel's clicks settle for a
     * moment before they reach the grid (`LibraryCellar`), and the counts are asked of what the
     * grid shows rather than of every click on the way -- a facet read is a second or two cold.
     */
    settled?: LibraryView;
    /**
     * Whether to offer its own "Clear all".
     *
     * False in the panel over the grid, where the chips above it carry their own -- two "clear
     * all"s a few hundred pixels apart was one control too many. True in the phone drawer, which
     * covers the chips.
     */
    clearAll?: boolean;
}

/**
 * A heading and what it heads, close together; the panel's own gap is what parts one section
 * from the next. They were one flat list with a single gap, so a heading stood as far from its
 * own filters as from the section above it.
 */
const Section: React.FC<{ label: string; count: number; children: React.ReactNode }> = ({
    label,
    count,
    children,
}) => (
    <Stack gap={6}>
        <SectionHeading label={label} count={count} />
        {children}
    </Stack>
);

/**
 * The library's history and yours with an item, as rows. "Unopened" and "Started" are the two
 * halves of "no" (§14j): nothing recorded at all, or opened -- or tasted -- and left.
 */
const WATCHED: { value: NonNullable<LibraryView["watched"]>; label: string }[] = [
    { value: "yes", label: "Yes" },
    { value: "no", label: "No" },
    { value: "never", label: "Unopened" },
    { value: "started", label: "Started" },
];

const REVIEWED: { value: "yes" | "no"; label: string }[] = [
    { value: "yes", label: "Yes" },
    { value: "no", label: "Not yet" },
];

/**
 * "Videos" rather than "Videos only", which reads as a filter that shows only videos —
 * confusing beside the Kind control, and doubly so because setting a row underneath does
 * exactly that. The headings themselves come from `fileFilterGroups`.
 */
const MOVEMENTS: { value: "yes" | "no"; label: string }[] = [
    { value: "yes", label: "Animated" },
    { value: "no", label: "Stills" },
];

/**
 * "Your 2 favourite performers": the ♥ chip's name, for its tooltip and accessible name.
 *
 * The chip itself says only "♥". It once spelled this out with both numbers -- "♥ 2 favourite
 * performers · 3 items" -- which was the widest thing in the section, and then "♥ (3)", the
 * items under the filter; that number went with the rest of the filter counts (§20 "Facets
 * without counts").
 */
const favoritesName = (kind: string, tags: number): string => {
    const noun = tags === 1 ? facetLabel(kind) : facetLabelPlural(kind);

    return `Your ${tags} favourite ${noun.toLowerCase()}`;
};

/**
 * The None chip's face, beside the ♥ (§14e), while it is off or set to "nobody yet".
 *
 * On performers: off it is a face drawn whole, because the first click asks for "any
 * performer"; set, a face drawn in dashes, nobody being there. Every facet whose "none" is not a
 * person has a dash -- the table's mark for no value.
 */
const noneGlyph = (kind: string, state: ChipState): React.ReactNode =>
    kind !== "performer" ? (
        "—"
    ) : state === "off" ? (
        <SomebodyGlyph size={14} />
    ) : (
        <NobodyGlyph size={14} />
    );

/**
 * None's third state, said the positive way round: "has some performer", drawn as a face
 * rather than as nobody struck through -- which read as the double negative it was.
 */
const someoneOf = (kind: string): { name: string; display: React.ReactNode } => ({
    name: `Some ${facetLabel(kind).toLowerCase()} tagged`,
    display:
        kind === "performer" ? (
            <>
                <SomebodyGlyph size={14} /> any
            </>
        ) : (
            "any"
        ),
});

/** `leadPick` keys for the three chips that have no tag id. */
const LEAD_FAVORITES = "♥";
const LEAD_HONORS = "honors";
const LEAD_NONE = "none";

/**
 * The first "with" chip of an "any of" facet, in the order they are drawn -- ♥, Honors, None, then the
 * tags box by box -- or null when the facet is in "all of".
 *
 * Every pick after it says "or" where its tick would be, so the row reads as the sentence it
 * is: "♥, or nobody tagged yet". The mode control under the chips says the same thing, but it
 * is under every tag in the section and easy never to see.
 */
const leadPick = (
    view: LibraryView,
    kind: string,
    boxes: { chips: { tagId: string }[] }[]
): string | null => {
    if (facetMode(view, kind) !== "any") return null;
    if (favoritesState(view, kind) === "with") return LEAD_FAVORITES;
    if (favoritesState(view, kind, "honoredTags") === "with") return LEAD_HONORS;
    if (noneState(view, kind) === "with") return LEAD_NONE;

    for (const { chips } of boxes) {
        const first = chips.find(({ tagId }) => chipState(view, tagId) === "with");

        if (first) return first.tagId;
    }

    return null;
};

/** Whether this chip is an alternative to an earlier one: picked, in "any of", and not first. */
const isAlternative = (lead: string | null, key: string): boolean => lead !== null && lead !== key;

/**
 * "Fits screen" is the screen's way up or square, as the screen is held now and after it is
 * turned (§14h) -- what plays full screen without bars down the sides.
 */
const ORIENTATIONS: { value: OrientationFilter; label: string }[] = [
    { value: "landscape", label: "Landscape" },
    { value: "portrait", label: "Portrait" },
    { value: "square", label: "Square" },
    { value: "fits", label: "Fits screen" },
];

export const FilterPanel: React.FC<FilterPanelProps> = ({
    view,
    onChange,
    settled,
    clearAll = true,
}) => {
    /** Clips or stills alone: no look, no history, no review passes (§14e "What a kind is"). */
    const small = view.kind === "clip" || view.kind === "capture";
    /**
     * Which measurements are worth offering, given what is on screen.
     *
     * A control that cannot work is absent rather than disabled (§14): a library filtered to
     * images has no duration to ask about, and a greyed-out row of bands would be five things
     * to read past on every visit. With no kind chosen, everything is offered — and choosing
     * one of the narrow ones sets the kind, so the question and the set it applies to stay
     * consistent without anybody having to do it in two steps.
     */

    const setMeasure = (measure: Measure) => (min: number | null, max: number | null) =>
        onChange(withMeasure(view, measure, min, max));

    const markFilterCount =
        (view.favorite !== null ? 1 : 0) +
        (view.unrated !== null ? 1 : 0) +
        (view.watched ? 1 : 0) +
        (view.notSeenFor !== null ? 1 : 0) +
        view.reviewedFor.length +
        view.notReviewedFor.length +
        (view.minRating !== null || view.maxRating !== null ? 1 : 0) +
        (view.kind === "clip" && view.unused ? 1 : 0);

    const dateFilterCount = DATE_AXES.filter((axis) => isDateSet(view.dates[axis])).length;

    const fileFilterCount =
        MEASURES.filter(
            (measure) => view.measures[measure].min !== null || view.measures[measure].max !== null
        ).length +
        (view.orientation ? 1 : 0) +
        (view.animated ? 1 : 0) +
        (view.playback ? 1 : 0);

    const { data, isLoading } = useLibraryFacets(settled ?? view);
    const { data: tagNames } = useTagNames(view);
    const honoredKinds = new Set(useHonoredTags().values());

    const facets = data?.facets ?? [];

    /** The keywords on performers and sources, which the Keywords section offers too (§14e). */
    const onPerformers = useKeywordsInUse("performer").data?.keywords;
    const onSources = useKeywordsInUse("source").data?.keywords;
    const carried = useMemo(
        () => keywordsOnCarriers({ performer: onPerformers ?? [], source: onSources ?? [] }),
        [onPerformers, onSources]
    );

    /**
     * Which facet a tag id belongs to, from what the panel has just been sent.
     *
     * The view holds ids alone, and switching a facet between "all of" and "any of" has to know
     * which of the flat `tags` are that facet's. Every id the filter names comes back from
     * `useTagNames`, and every chip drawn in its facet's values.
     */
    const kindOf = (tagId: string): string | undefined =>
        tagNames?.referencedTags[tagId]?.kind ??
        facets.find((facet) => facet.values.some((value) => value.tagId === tagId))?.kind ??
        (carried.some((keyword) => keyword.tagId === tagId) ? "tag" : undefined);

    /** Whether the Keywords section has a pick, with or without, and so where it looks. */
    const keywordPicked =
        withPicks(view, "tag", kindOf) > 0 || view.notTags.some((tagId) => kindOf(tagId) === "tag");
    const reach = keywordReach(view, keywordPicked);

    const [advancedOpen, setAdvancedOpen] = useState(false);
    const { data: stats } = useLibraryStats();
    // Offered only while an administrator has the playback check on (§8) -- and still shown
    // while it is set, so a view that arrived with it can always be cleared from here.
    const offerPlayback = stats?.playbackCheck === true || view.playback !== null;
    const names = useFilterNames(view);
    const { data: passList } = useReviewPasses();
    // This room's passes, and any the view names that the list no longer has.
    const reviewRows = [
        ...(passList?.passes ?? []),
        ...[...view.reviewedFor, ...view.notReviewedFor]
            .filter(
                (id) => passList !== undefined && !passList.passes.some((pass) => pass.id === id)
            )
            .map((id) => ({ id, name: "A review pass that has gone" })),
    ];
    const advancedCount = advancedGroups(view).length;

    /**
     * The facets, laid out exactly as the item page's tag editor lays them out (§14b).
     *
     * Keywords, Performers and Sources share a table and nothing else a person cares about: a
     * performer is who is in it, a source is where it came from, a keyword is what somebody
     * called it. So each is a section of its own, and inside it one box per system -- Shared,
     * then Private, on Keywords alone, the only facet that can be private (§6). The same sections, in the same order,
     * with the same line over each box, as where the tags were written: a filter that grouped
     * them differently would be a second vocabulary for one set of things.
     *
     * **Only what has something in it is drawn.** Every facet and box used to be, empty or not,
     * as the editor draws them -- so a library with no sources said "No sources yet" in the
     * middle of a filter, on every visit, about a filter nobody could use. The objection was
     * that a section appearing would move everything below it the first time; but a tag is
     * never made from this panel, so that move happens while nobody is pointing at it. A facet
     * a scraper invented follows, if anything carries it.
     */
    const sections = [
        ...tagKinds,
        ...new Set(
            facets.map((facet) => facet.kind).filter((kind) => !tagKinds.includes(kind as never))
        ),
    ]
        .map((kind) => {
            const scopes: TagScope[] = allowsPrivate(kind) ? ["public", "private"] : ["public"];
            const allBoxes = scopes.map((scope) => ({
                scope,
                facet: facets.find((facet) => facet.kind === kind && facet.scope === scope),
            }));
            const picks = withPicks(view, kind, kindOf);
            const also = kind === "tag" && reach !== "items" ? carried : [];
            const boxes = allBoxes
                .map(({ scope, facet }) => ({
                    scope,
                    chips: ((): KeywordChip[] =>
                        kind === "tag"
                            ? keywordChips(
                                  facet?.values ?? [],
                                  also.filter((each) => each.private === (scope === "private")),
                                  reach,
                                  (tagId) => chipState(view, tagId) !== "off"
                              )
                            : (facet?.values ?? []))(),
                }))
                .filter(({ chips }) => chips.length > 0);
            const listed = new Set(
                allBoxes.flatMap(({ facet }) => facet?.values.map((value) => value.tagId) ?? [])
            );
            const unlisted = also.filter(({ tagId }) => !listed.has(tagId)).length;

            return {
                kind,
                boxes,
                picks,
                // Offered once the chips cannot show every value: then a name is a search away.
                findAmong:
                    allBoxes.some(({ facet }) => facet?.truncated) || unlisted > CARRIED_CHIPS
                        ? kind === "tag" && reach === "carriers"
                            ? also.length
                            : allBoxes.reduce((sum, { facet }) => sum + (facet?.total ?? 0), 0) +
                              unlisted
                        : null,
                also,
                lead: leadPick(view, kind, boxes),
                // The ♥ chip lives on whichever box the server attached it to: one per facet.
                favorites: allBoxes.find((box) => box.facet?.favorites)?.facet?.favorites ?? null,
                showHonors:
                    honoredKinds.has(kind) || favoritesState(view, kind, "honoredTags") !== "off",
                // Counted against the section's own picks, or every selection would be reported
                // under every heading -- "without" chips included, since they narrow too.
                selected:
                    picks +
                    view.notTags.filter((tagId) => kindOf(tagId) === kind).length +
                    (favoritesState(view, kind) === "without" ? 1 : 0) +
                    (favoritesState(view, kind, "honoredTags") === "without" ? 1 : 0) +
                    (noneState(view, kind) === "without" ? 1 : 0) +
                    (countRange(view, kind) !== null ? 1 : 0),
            };
        })
        // A section with a pick in it stays, chips or not: its heading's count is the only
        // place in the panel that says the pick is there.
        .filter(
            (section) =>
                section.boxes.length > 0 || section.favorites !== null || section.selected > 0
        );

    const recordPick = useRecordTagPick();

    /**
     * A tag chip moved along its cycle. Setting one -- with or without -- is remembered as a
     * pick, so the facet offers it first next time (§14e "Which chips a facet shows").
     */
    const cycleTag = (tagId: string, kind: string) => {
        const moved = cycleChip(view, tagId, kind);
        // The section's first keyword says where it looks; picks from before keep what they meant.
        const next = kind === "tag" && !keywordPicked ? { ...moved, keywordsOn: reach } : moved;

        if (chipState(next, tagId) !== "off") recordPick(tagId);
        onChange(next);
    };

    /** A name chosen in a facet's find box: set "with", unless it is already set either way. */
    const pickFound = (tagId: string, kind: string) => {
        if (chipState(view, tagId) === "off") cycleTag(tagId, kind);
    };

    /**
     * Which row in "The file" is open, or null for all closed.
     *
     * One at a time, and closed by default. Every row open at once is the state that made the
     * panel unusable -- about 500px of wrapped chips in a 260px column, which put the tag
     * facets below the fold on a 1080p screen. Opening one closes the last, so the panel's
     * height stays roughly constant however long somebody spends in it.
     *
     * Keyed by a plain string rather than by `Measure`, because orientation and movement are
     * not measurements and still belong in the same one-at-a-time group: two rows in one
     * section that opened independently would imply a difference in how they behave, and
     * there is none.
     */
    const [openRow, setOpenRow] = useState<string | null>(null);

    const rowProps = (id: string) => ({
        open: openRow === id,
        onToggle: () => setOpenRow((current) => (current === id ? null : id)),
    });

    const measureProps = (measure: Measure) => ({
        ...rowProps(measure),
        onChange: setMeasure(measure),
        ...view.measures[measure],
    });

    /**
     * One row of "The file", by name.
     *
     * A switch rather than a lookup table built above the component, because every arm closes
     * over `view` and `onChange`. Exhaustive by type, so adding a row to `fileFilterGroups`
     * without giving it a control is a compile error rather than a gap in the panel.
     */
    const renderRow = (row: FileFilterRow) => {
        switch (row) {
            case "resolution":
                return (
                    <RangeFilter
                        key={row}
                        label="Resolution"
                        bands={RESOLUTION_BANDS}
                        unit="px"
                        hint="Measured on the shorter side, so an upright video is judged by its width."
                        {...measureProps("resolution")}
                    />
                );
            case "sizeMb":
                return (
                    <RangeFilter
                        key={row}
                        label="File size"
                        bands={SIZE_BANDS}
                        unit="MB"
                        {...measureProps("sizeMb")}
                    />
                );
            case "durationSec":
                return (
                    <RangeFilter
                        key={row}
                        label="Length"
                        bands={DURATION_BANDS}
                        unit="sec"
                        {...measureProps("durationSec")}
                    />
                );
            case "bitrateKbps":
                return (
                    <RangeFilter
                        key={row}
                        label="Bit rate"
                        bands={BITRATE_BANDS}
                        unit="kbps"
                        {...measureProps("bitrateKbps")}
                    />
                );
            case "fps":
                return (
                    <RangeFilter
                        key={row}
                        label="Frame rate"
                        bands={FPS_BANDS}
                        unit="fps"
                        {...measureProps("fps")}
                    />
                );
            case "orientation":
                return (
                    <ChoiceFilter
                        key={row}
                        label="Orientation"
                        options={ORIENTATIONS}
                        value={view.orientation}
                        onChange={(orientation) => onChange({ ...view, orientation })}
                        {...rowProps("orientation")}
                    />
                );
            case "animated":
                return (
                    <ChoiceFilter
                        key={row}
                        label="Movement"
                        options={MOVEMENTS}
                        value={view.animated}
                        onChange={(animated) =>
                            onChange({
                                ...view,
                                animated,
                                // Asking whether a picture moves is a question only an image
                                // can answer, so the view narrows to say so rather than
                                // emptying itself of every video without comment.
                                kind: animated === null ? view.kind : "image",
                            })
                        }
                        {...rowProps("animated")}
                    />
                );
        }
    };

    return (
        // No inset of its own: the panel over the grid and the phone's drawer each pay for one.
        <Stack gap="xl" className={classes.panel}>
            {clearAll && hasClearableFilters(view) && (
                <Button
                    variant="subtle"
                    size="compact-sm"
                    color="brass"
                    onClick={() => onChange(clearFilters(view))}
                    style={{ alignSelf: "flex-end" }}
                >
                    Clear all
                </Button>
            )}

            {/* Not in a room that does not embed (§21), and not for clips or stills, which a
                look has never seen. */}
            {roomRuns("embed") && !small && (
                <Section label="Look" count={hasLook(view) ? 1 : 0}>
                    <LookSection view={view} onChange={onChange} />
                </Section>
            )}

            {/* A still has no marks of its own, and a clip no history (§14e "What a kind is"). */}
            {view.kind !== "capture" && (
                <Section label="Your marks" count={markFilterCount}>
                    {view.kind === "clip" && (
                        <Stack gap="xs" mb="xs">
                            <Switch
                                label="Not in a reel yet"
                                color="brass"
                                checked={view.unused}
                                onChange={(event) =>
                                    onChange({ ...view, unused: event.currentTarget.checked })
                                }
                            />
                            {/* "Or its video" for every tag picked below (§14d "Tagging clips"): a clip
                                does not carry its video's tags, and sometimes that is what is meant. */}
                            <Switch
                                label="Tags may be on the clip's video"
                                color="brass"
                                checked={view.orVideo}
                                onChange={(event) =>
                                    onChange({ ...view, orVideo: event.currentTarget.checked })
                                }
                            />
                        </Stack>
                    )}

                    {/* Both ways, as the tag sections' chips are (§14e): favourites, then
                        everything but them; unrated, then rated. One click moves each along. */}
                    <Group gap={6}>
                        <TriChip
                            accent="oxblood"
                            name="Favourites"
                            display={<MarkLabel mark="favorite">Favourites</MarkLabel>}
                            state={markChipState(view.favorite)}
                            onCycle={() => onChange({ ...view, favorite: nextMark(view.favorite) })}
                        />
                        <TriChip
                            name="Unrated"
                            opposite={{ name: "Rated", display: "Rated" }}
                            state={markChipState(view.unrated)}
                            onCycle={() => {
                                const unrated = nextMark(view.unrated);

                                // Unrated rules out a rating band: an item cannot be both unrated
                                // and rated at least three, so allowing both would guarantee an
                                // empty grid with no obvious cause. Rated sits fine beside one.
                                onChange({
                                    ...view,
                                    unrated,
                                    minRating: unrated === "yes" ? null : view.minRating,
                                    maxRating: unrated === "yes" ? null : view.maxRating,
                                });
                            }}
                        />
                    </Group>

                    <Stack gap={0}>
                        {/* Yes and no, because the row already asks the question. Spelling the
                            answers out again -- "Seen", "Unseen" -- renamed the control in the
                            middle of itself. */}
                        {!small && (
                            <ChoiceFilter
                                label="Watched"
                                options={WATCHED}
                                value={view.watched}
                                onChange={(watched) => onChange({ ...view, watched })}
                                {...rowProps("watched")}
                            />
                        )}

                        {/* How long since you last saw it, never-viewed included (§14j): the
                            "loved, not seen lately" shelf's See all lands here. */}
                        {!small && (
                            <ChoiceFilter
                                label="Not seen for"
                                options={[
                                    ...NOT_SEEN_FOR_CHOICES,
                                    // A hand-edited or shelf-made value still shows as chosen.
                                    ...(view.notSeenFor !== null &&
                                    !NOT_SEEN_FOR_CHOICES.includes(view.notSeenFor)
                                        ? [view.notSeenFor]
                                        : []),
                                ].map((days) => ({
                                    value: String(days),
                                    label: NOT_SEEN_FOR_SHORT[days] ?? `${days} d`,
                                }))}
                                value={view.notSeenFor === null ? null : String(view.notSeenFor)}
                                onChange={(days) =>
                                    onChange({
                                        ...view,
                                        notSeenFor: days === null ? null : Number(days),
                                    })
                                }
                                {...rowProps("notSeenFor")}
                            />
                        )}

                        {/* Two rows of stars rather than one two-ended control, because "at
                            least" is the question nearly everybody asks and it should cost one
                            click. "At most" is the re-review case — three stars and under, to go
                            back through. */}
                        <FilterRow
                            label="Rating"
                            value={
                                view.minRating !== null || view.maxRating !== null
                                    ? describeRating(view.minRating, view.maxRating)
                                    : null
                            }
                            {...rowProps("rating")}
                        >
                            <Group gap="xs" align="center">
                                <Text size="sm" c="dimmed" w={58}>
                                    At least
                                </Text>
                                <Rating
                                    value={view.minRating ?? 0}
                                    color="brass"
                                    size="sm"
                                    onChange={(value) =>
                                        onChange({
                                            ...view,
                                            // Clicking the current minimum clears it — the only
                                            // way back to "any rating" without another control.
                                            minRating: value === view.minRating ? null : value,
                                            unrated: view.unrated === "yes" ? null : view.unrated,
                                        })
                                    }
                                />
                            </Group>
                            <Group gap="xs" align="center">
                                <Text size="sm" c="dimmed" w={58}>
                                    At most
                                </Text>
                                <Rating
                                    value={view.maxRating ?? 0}
                                    color="brass"
                                    size="sm"
                                    onChange={(value) =>
                                        onChange({
                                            ...view,
                                            maxRating: value === view.maxRating ? null : value,
                                            unrated: view.unrated === "yes" ? null : view.unrated,
                                        })
                                    }
                                />
                            </Group>
                        </FilterRow>

                        {/* Reviewed for each of your passes in this room (§14d): what the d key
                            leaves behind on the item page. "Not yet" is a backlog, and passes
                            combine -- reviewed for Players, not yet for Wins. Absent until there
                            is a pass; one the view names that has gone still shows, so it can be
                            cleared from here. */}
                        {!small &&
                            reviewRows.map((pass) => (
                                <ChoiceFilter
                                    key={pass.id}
                                    label={`Reviewed for ${pass.name}`}
                                    options={REVIEWED}
                                    value={reviewFilterState(view, pass.id)}
                                    onChange={(state) =>
                                        onChange(withReviewFilter(view, pass.id, state))
                                    }
                                    {...rowProps(`review:${pass.id}`)}
                                />
                            ))}
                    </Stack>
                </Section>
            )}

            {/* Its own section rather than rows of "The file": when somebody added an item is
                not a property of the file, and these two are not offered to the Advanced
                editor's rules, which build from that section's rows (§14e "Dates"). Shares
                the one-row-open state, so opening a date closes a measurement. */}
            <Section label="Dates" count={dateFilterCount}>
                <Stack gap={0}>
                    <DateFilter
                        label="Date added"
                        range={view.dates.added}
                        onChange={(range) => onChange(withDateRange(view, "added", range))}
                        {...rowProps("date:added")}
                    />
                    <DateFilter
                        label="Date captured"
                        hint="From the file's own metadata. Items that do not say when they were captured are left out."
                        range={view.dates.captured}
                        onChange={(range) => onChange(withDateRange(view, "captured", range))}
                        {...rowProps("date:captured")}
                    />
                </Stack>
            </Section>

            <Section label="The file" count={fileFilterCount}>
                {/* Tight, because each child is one row rather than a block of chips. Which rows
                appear, in which groups, is decided by `fileFilterGroups` rather than by
                conditionals here -- it is a question with a right answer, and a JSX tree of
                `showVideoMeasures &&` is one nobody can check (§14e). */}
                <Stack gap={0}>
                    {fileFilterGroups(view.kind).map((group) => (
                        // Keyed by its first row: filtered to one kind every label is null, and
                        // keying on the label gave each group the same key.
                        <Stack key={group.rows[0] ?? group.label} gap={0}>
                            {group.label && (
                                <Text size="xs" c="dimmed" fs="italic" pt={8}>
                                    {group.label}
                                </Text>
                            )}
                            {group.rows.map((row) => renderRow(row))}
                        </Stack>
                    ))}

                    {offerPlayback && (
                        <Switch
                            pt={8}
                            label="Won't play in a browser"
                            description="Videos the app expects a browser to refuse"
                            color="brass"
                            checked={view.playback !== null}
                            onChange={(event) =>
                                onChange({
                                    ...view,
                                    playback: event.currentTarget.checked ? "blocked" : null,
                                    // Only videos can match, so it narrows the kind as the
                                    // video-only rows above do.
                                    kind: event.currentTarget.checked ? "video" : view.kind,
                                })
                            }
                        />
                    )}
                </Stack>
            </Section>

            {sections.map((section) => (
                <Stack key={section.kind} gap={6}>
                    <SectionHeading
                        label={facetLabelPlural(section.kind)}
                        count={section.selected}
                    />

                    <Group gap={6}>
                        {/* Favourites ♥ (§14e): any of your favourite tags of this facet, live
                            -- so a saved view keeps up as favourites change. Absent until
                            somebody has a favourite here, rather than a chip that can only ever
                            say nought. */}
                        {section.favorites !== null && (
                            <TriChip
                                accent="oxblood"
                                name={favoritesName(section.kind, section.favorites.tags)}
                                state={favoritesState(view, section.kind)}
                                onCycle={() => onChange(cycleFavorites(view, section.kind))}
                                display={<MarkLabel mark="favorite" />}
                                or={isAlternative(section.lead, LEAD_FAVORITES)}
                            />
                        )}
                        {/* Honors (§6): the few above the ♥, asked the same way. Absent until
                            one of this facet has been honored, as the ♥ is. */}
                        {section.showHonors && (
                            <TriChip
                                accent="oxblood"
                                name={`Your honoured ${facetLabelPlural(section.kind).toLowerCase()}`}
                                state={favoritesState(view, section.kind, "honoredTags")}
                                onCycle={() =>
                                    onChange(cycleFavorites(view, section.kind, "honoredTags"))
                                }
                                display={<MarkLabel mark="honored" />}
                                or={isAlternative(section.lead, LEAD_HONORS)}
                            />
                        )}
                        {/* None (§14e): nothing of this facet tagged yet, or -- without -- at
                            least something. Uncounted: see `TriChip`'s count. */}
                        <TriChip
                            name={`No ${facetLabel(section.kind).toLowerCase()} tagged`}
                            state={noneState(view, section.kind)}
                            onCycle={() => onChange(cycleNone(view, section.kind, kindOf))}
                            display={noneGlyph(section.kind, noneState(view, section.kind))}
                            opposite={someoneOf(section.kind)}
                            or={isAlternative(section.lead, LEAD_NONE)}
                        />
                    </Group>

                    {/* How many (§14e): a count of this facet, from one up -- nought is None,
                        just above. Shares the one-row-open state with the file's rows. */}
                    <TagCountFilter
                        kind={section.kind}
                        min={countRange(view, section.kind)?.min ?? null}
                        max={countRange(view, section.kind)?.max ?? null}
                        // "To 3" alone means one to three here: the row never asks for nought.
                        onChange={(min, max) =>
                            onChange(
                                setCount(
                                    view,
                                    section.kind,
                                    min ?? (max !== null ? 1 : null),
                                    max,
                                    kindOf
                                )
                            )
                        }
                        {...rowProps(`count:${section.kind}`)}
                    />

                    {/* Look on (§14e): the items, whoever they are of or from, or either.
                        Only once a keyword is on a performer or a source, when it can differ. */}
                    {section.kind === "tag" && (carried.length > 0 || view.keywordsOn) && (
                        <Group gap={6} align="center" wrap="nowrap">
                            <Text size="xs" c="dimmed" style={{ whiteSpace: "nowrap" }}>
                                Look on
                            </Text>
                            <SegmentedControl
                                size="xs"
                                color="brass"
                                value={reach}
                                onChange={(value) =>
                                    onChange({
                                        ...view,
                                        keywordsOn: value as typeof reach,
                                        page: 0,
                                    })
                                }
                                data={[
                                    { value: "anywhere", label: "Anywhere" },
                                    { value: "items", label: "Item" },
                                    {
                                        value: "carriers",
                                        label: `${facetLabel("performer")} or ${facetLabel("source").toLowerCase()}`,
                                    },
                                ]}
                                aria-label="Where the keywords are looked for"
                            />
                        </Group>
                    )}

                    {/* Past what the chips can show, a name is found by typing it (§14e
                        "Which chips a facet shows"): every value of the facet, both systems. */}
                    {section.findAmong !== null && (
                        <FacetFind
                            kind={section.kind}
                            label={facetLabelPlural(section.kind)}
                            total={section.findAmong}
                            filterParams={facetParams(view)}
                            view={view}
                            onPick={(tagId) => pickFound(tagId, section.kind)}
                            also={section.also}
                            onlyAlso={section.kind === "tag" && reach === "carriers"}
                        />
                    )}

                    {section.boxes.map(({ scope, chips }) => (
                        <Stack key={scope} gap={4}>
                            {/* The item page's line, where it has anything to say: Shared
                                or Private on Keywords, the only facet that can be either
                                (§6). A performer or a source is never called shared. Shared
                                needs no saying when it is the only box drawn; Private always
                                does, being yours alone. */}
                            {(scope === "private" || section.boxes.length > 1) && (
                                <ScopeLabel scope={scope} />
                            )}

                            <Group gap={6}>
                                {chips.map((value) => (
                                    <TriChip
                                        key={value.tagId}
                                        name={value.name}
                                        count={value.uses}
                                        note={value.note}
                                        state={chipState(view, value.tagId)}
                                        onCycle={() => cycleTag(value.tagId, section.kind)}
                                        or={isAlternative(section.lead, value.tagId)}
                                    />
                                ))}
                            </Group>
                        </Stack>
                    ))}

                    {/* "All of" or "any of", offered once there is a choice to make: with
                        nought or one pick the two are the same filter (§14e). Said in words,
                        never AND and OR, which people reliably read the wrong way round. Under
                        the chips rather than above them, so it arriving on the second pick does
                        not push the chip just clicked out from under the pointer. */}
                    {section.picks >= 2 && (
                        <Group gap={6} align="center" wrap="nowrap">
                            <Text size="xs" c="dimmed">
                                {/* All, there, is all on the same one (§6). */}
                                {section.kind === "tag" && reach === "carriers"
                                    ? `One ${carrierWords()} with`
                                    : "Items with"}
                            </Text>
                            <SegmentedControl
                                size="xs"
                                color="brass"
                                value={facetMode(view, section.kind)}
                                onChange={(mode) =>
                                    onChange(
                                        setFacetMode(view, section.kind, mode as FacetMode, kindOf)
                                    )
                                }
                                data={[
                                    { value: "all", label: "all of these" },
                                    { value: "any", label: "any of these" },
                                ]}
                                aria-label={`Match all or any of the picked ${facetLabelPlural(section.kind).toLowerCase()}`}
                            />
                        </Group>
                    )}
                </Stack>
            ))}

            {/* Once, on the first visit only: every later filter change keeps the last answer
                on screen while the next is asked for (`useLibraryFacets`). */}
            {isLoading && (
                <Text size="sm" c="dimmed">
                    Loading tags…
                </Text>
            )}

            {!isLoading && facets.length === 0 && (
                <Text size="sm" c="dimmed">
                    Tags added on an item&apos;s page show up here as filters.
                </Text>
            )}

            {/* The door to everything the sections cannot say: "or" across facets, "none of",
                the file and your marks mixed in one condition (§14e). At the foot because it
                is the last resort, not the first -- most questions are answered above -- but a
                full-width button that says what it is for, and that says what it is doing once
                it is doing something: a subtle link at the bottom of a long column was found
                by nobody, and a group in force there was invisible from the panel. */}
            <Stack gap={6}>
                <SectionHeading label="Advanced" count={advancedCount} />
                {advancedGroups(view).map((group, index) => (
                    <Text key={index} size="xs" c="dimmed">
                        {index > 0 ? "and also " : "Items matching "}
                        <Text span fw={600} c="var(--mantine-color-text)">
                            {describeGroup(group, names)}
                        </Text>
                    </Text>
                ))}
                <Button
                    variant="light"
                    color="brass"
                    fullWidth
                    onClick={() => setAdvancedOpen(true)}
                >
                    {advancedCount > 0 ? "Edit advanced filters…" : "Combine with any / none of…"}
                </Button>
            </Stack>

            <AdvancedFilterModal
                opened={advancedOpen}
                view={view}
                onApply={(next) => {
                    onChange(next);
                    setAdvancedOpen(false);
                }}
                onClose={() => setAdvancedOpen(false)}
            />
        </Stack>
    );
};
