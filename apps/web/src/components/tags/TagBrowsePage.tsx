"use client";

import { useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
    Alert,
    Button,
    Center,
    Drawer,
    Group,
    Loader,
    SegmentedControl,
    Select,
    Stack,
} from "@mantine/core";
import { useDisclosure, useElementSize, useMediaQuery } from "@mantine/hooks";

import {
    sortDirectionSchema,
    tagBrowseNaturalDirection,
    tagBrowseSortSchema,
    isDescribedKind,
    type SortDirection,
    type TagBrowseSort,
    type TagMapQuery,
    type TagScope,
} from "@private-stock/core";

import { useAuth } from "@/lib/api/AuthProvider";
import { useKeywordNames, useTagBrowse, useTagMap, type TagBrowseFilters } from "@/lib/api/tags";
import {
    activeTagFilters,
    answered,
    asksOwnKeywordsOnly,
    NO_TAG_FILTERS,
    onlyMark,
    TAG_SORTS,
    tagBrowseFields,
    tagGridHref,
    tagSortLabel,
    tagSortsFor,
} from "@/lib/tagBrowseView";
import { TAG_VIEW_LABELS, TAG_VIEWS, useTagView, type TagView } from "@/lib/tagView";
import { useTagSeed } from "@/lib/useTagSeed";
import { defineView, useUrlSearch, useUrlView } from "@/lib/urlView";
import { TOUCH_SEGMENTS } from "@/lib/touchSegments";
import {
    BROWSE_TOUCH_HEIGHT,
    BrowseToolbar,
    useBrowseWide,
} from "@/components/browse/BrowseToolbar";
import { ChoiceMenu } from "@/components/ChoiceMenu";
import { FilterChips } from "@/components/library/FilterChips";
import { FilterOverlay, FiltersButton } from "@/components/library/FilterOverlay";
import { OrderMenu } from "@/components/library/OrderMenu";
import { PagePlate } from "@/components/shell/PagePlate";
import { SearchInput } from "@/components/SearchInput";

import { TagBrowseList } from "./TagBrowseList";
import classes from "./TagBrowsePage.module.scss";
import { TagFilterPanel } from "./TagFilterPanel";
import { TagMapSection } from "./TagMapSection";

/**
 * A facet to look through: Performers, Sources or Keywords (§6 "Tags").
 *
 * One component for the three pages because they differ only in the facet and in how many
 * systems they show. The same five views for each -- hang, tiles, rows, table, map -- and each
 * facet remembers its own on this device (`useTagView`); the filters and the order carry across
 * all five. Keywords is the one facet that can be private, so it lists yours first --
 * the ones you made for yourself are the ones you came for -- and then the library's.
 *
 * The library's frame: the order in a pinned row, the filters behind a button there, opening over
 * the list -- in a drawer on a phone -- and a chip for each one on. All of it is in the address (§14b), so opening
 * somebody and coming back keeps it.
 *
 * Search, order and filters are shared across both lists on that page: two search boxes one above the
 * other would each look like the one that searches everything.
 */

export interface TagBrowseSection {
    scope: TagScope;
    heading?: string;
    /** Said when the list is empty; null leaves the section out entirely. */
    empty: string | null;
}

/** The width the working row was measured at with everything on it, on one line. */
const ROOMY = "(min-width: 80em)";

interface TagBrowsePageProps {
    kind: string;
    title: string;
    eyebrow: string;
    lede?: string;
    sections: TagBrowseSection[];
}

/** The private list's counts added to the shared one's: the panel is over both. */
const addCounts = (
    lists: (Record<string, number> | undefined)[]
): Record<string, number> | undefined => {
    const loaded = lists.filter((list) => list !== undefined);

    if (loaded.length === 0) return undefined;

    const sum: Record<string, number> = {};

    for (const list of loaded) {
        for (const [key, count] of Object.entries(list)) sum[key] = (sum[key] ?? 0) + count;
    }

    return sum;
};

export const TagBrowsePage: React.FC<TagBrowsePageProps> = ({
    kind,
    title,
    eyebrow,
    lede,
    sections,
}) => {
    const { hasScope } = useAuth();
    const { seed, reshuffle } = useTagSeed();
    // Three pages share this component, so the view is bound to whichever one this is.
    const pathname = usePathname();
    const browseView = useMemo(() => defineView(pathname, tagBrowseFields), [pathname]);
    const [view, apply] = useUrlView(browseView);
    // An order by a keyword's videos goes when the keyword does.
    const sorts = tagSortsFor(kind, view);
    const sort = sorts.includes(view.sort) ? view.sort : "count";
    // The same 300ms the library search and the vocabulary table use.
    const [search, setSearch] = useUrlSearch(
        view.search,
        (settled) => apply({ search: settled }),
        300
    );
    const [done, setDone] = useState<string | null>(null);
    const wide = useBrowseWide();
    const [tagView, chooseView] = useTagView(kind);
    const [filtersOpen, filterSwitch] = useDisclosure(false);
    const filterButtonRef = useRef<HTMLButtonElement>(null);
    /** Room for the five views side by side in the working row; below it they are a menu. */
    const roomy = useMediaQuery(ROOMY);
    const { ref: toolbarRef, height: toolbarHeight } = useElementSize();
    const chips = activeTagFilters(view, useKeywordNames([...view.keywords, ...view.notKeywords]));
    const searchTerm = view.search.trim();
    /** Asked by keywords and nothing else: the grid can hold them all (`tagGridHref`). */
    const onlyKeywords = asksOwnKeywordsOnly(view);
    /** Asked by one of the viewer's own marks and nothing else, which the grid holds whole too. */
    const askedByMark = onlyMark(view);

    const mapFiltersFor = (scope: TagScope): TagMapQuery => ({
        kind,
        scope,
        search: searchTerm || undefined,
        favorite: answered(view.favorite),
        honored: answered(view.honored),
        picture: view.picture === "any" ? undefined : view.picture,
        sharpness: view.sharpness,
        videos: answered(view.videos),
        photos: answered(view.photos),
        clips: answered(view.clips),
        named: answered(view.named),
        size: view.size,
        rating: view.rating,
        keywords: view.keywords,
        keywordMatch: view.keywordMatch,
        notKeywords: view.notKeywords,
        keywordsOn: view.keywordsOn,
        keywordAmount: view.keywordAmount,
    });
    const filtersFor = (scope: TagScope): TagBrowseFilters => ({
        ...mapFiltersFor(scope),
        sort,
        direction: sort === "random" ? undefined : (view.direction ?? undefined),
        seed,
        // Only the table has a column for them (§6).
        rowKeywords: tagView === "table" && isDescribedKind(kind),
    });
    // The lists' own queries, read again for the panel's counts: same keys, so no more requests.
    // The map's, while it is the view: it makes the same pass, and the rows are not asked for.
    const has = (scope: TagScope) => sections.some((section) => section.scope === scope);
    const mapping = tagView === "map";
    const listing = tagView !== null && !mapping;
    const shared = useTagBrowse(filtersFor("public"), listing && has("public"));
    const own = useTagBrowse(filtersFor("private"), listing && has("private"));
    const sharedMap = useTagMap(mapFiltersFor("public"), mapping && has("public"));
    const ownMap = useTagMap(mapFiltersFor("private"), mapping && has("private"));
    const counts = mapping
        ? addCounts([sharedMap.data?.counts, ownMap.data?.counts])
        : addCounts([shared.data?.pages[0]?.counts, own.data?.pages[0]?.counts]);
    const sortBy = (next: TagBrowseSort, direction: SortDirection | null) =>
        apply({ sort: next, direction });

    const { directions } = TAG_SORTS[sort];
    // New pictures. Under the shuffle the same seed is the order too, so there it reshuffles that;
    // otherwise the rows stay where they are, which is the difference between refreshing a view
    // and losing your place in it. Offered where the seed shows: a row's mosaic, and a stand-in
    // on a hang or a tile -- not on performers' frames, which nearly all have a picture of their
    // own, and not on the table or the map, which draw no strips.
    const reshuffleLabel =
        tagView === "map"
            ? null
            : sort === "random"
              ? "Reshuffle"
              : tagView === "rows" ||
                  ((tagView === "hang" || tagView === "tiles") && kind !== "performer")
                ? "Reshuffle pictures"
                : null;

    const orders = sorts.map((value) => ({ value, label: tagSortLabel(value) }));
    const direction = view.direction ?? tagBrowseNaturalDirection(sort);
    // A new order starts in its own direction: "Fewest" carried over would be "A–Z".
    const changeSort = (next: TagBrowseSort) => sortBy(next, null);
    const changeDirection = (next: SortDirection) =>
        apply({ direction: next === tagBrowseNaturalDirection(sort) ? null : next });

    /** A phone's order: the same two controls as the row's menu, spread out in the drawer. */
    const drawerOrder = (
        <Stack gap="sm">
            <Select
                aria-label="Sort by"
                value={sort}
                onChange={(value) => changeSort(tagBrowseSortSchema.parse(value))}
                data={orders}
                allowDeselect={false}
                styles={{ input: { height: BROWSE_TOUCH_HEIGHT } }}
            />
            {directions && (
                <SegmentedControl
                    aria-label="Order"
                    value={direction}
                    onChange={(value) => changeDirection(sortDirectionSchema.parse(value))}
                    data={[
                        { value: "asc", label: directions[0] },
                        { value: "desc", label: directions[1] },
                    ]}
                    size="sm"
                    fullWidth
                    styles={TOUCH_SEGMENTS}
                />
            )}
        </Stack>
    );

    const views = TAG_VIEWS.map((value) => ({ value, label: TAG_VIEW_LABELS[value] }));

    const filtersButton = (
        <FiltersButton
            ref={filterButtonRef}
            count={chips.length}
            opened={filtersOpen}
            onClick={filterSwitch.toggle}
            height={wide ? undefined : BROWSE_TOUCH_HEIGHT}
        />
    );
    const searchBox = (
        <SearchInput
            placeholder={`Find ${title.toLowerCase()}`}
            value={search}
            onChange={setSearch}
            className={classes.search}
            styles={wide ? undefined : { input: { height: BROWSE_TOUCH_HEIGHT } }}
            aria-label={`Find ${title.toLowerCase()}`}
        />
    );

    const panel = (
        <TagFilterPanel kind={kind} view={view} onChange={apply} counts={counts} touch={!wide} />
    );

    return (
        <Stack gap="lg">
            <PagePlate eyebrow={eyebrow} title={title} lede={lede} />

            <BrowseToolbar rootRef={toolbarRef}>
                {wide ? (
                    <>
                        {filtersButton}
                        {searchBox}
                        <OrderMenu
                            sort={sort}
                            label={tagSortLabel(sort)}
                            directions={directions}
                            direction={direction}
                            options={orders}
                            onSort={changeSort}
                            onDirection={changeDirection}
                        />
                    </>
                ) : (
                    <Group gap="xs" wrap="nowrap">
                        {searchBox}
                        {filtersButton}
                    </Group>
                )}
                {tagView &&
                    (wide && !roomy ? (
                        <ChoiceMenu
                            label="View"
                            value={tagView}
                            options={views}
                            onChange={chooseView}
                        />
                    ) : (
                        <SegmentedControl
                            aria-label="View"
                            value={tagView}
                            onChange={(next) =>
                                chooseView(TAG_VIEWS.find((v) => v === next) ?? tagView)
                            }
                            data={views}
                            color="brass"
                            size="sm"
                            fullWidth={!wide}
                            styles={wide ? undefined : TOUCH_SEGMENTS}
                        />
                    ))}
                {reshuffleLabel && (
                    <Button
                        variant="subtle"
                        color="brass"
                        size="sm"
                        mih={wide ? undefined : BROWSE_TOUCH_HEIGHT}
                        onClick={reshuffle}
                    >
                        {reshuffleLabel}
                    </Button>
                )}
            </BrowseToolbar>

            {/* One line, cleared by the next action -- the management page's reason: every
                change from a row's menu is retroactive, and the count is the evidence. */}
            {done && (
                <Alert variant="light" color="brass" onClose={() => setDone(null)} withCloseButton>
                    {done}
                </Alert>
            )}

            <FilterChips
                filters={chips.map((chip) => ({
                    id: chip.id,
                    label: chip.label,
                    onRemove: () => apply(chip.clear),
                }))}
                onClearAll={() => apply(NO_TAG_FILTERS)}
            />

            <FilterOverlay
                opened={filtersOpen && wide}
                onClose={filterSwitch.close}
                buttonRef={filterButtonRef}
                toolbarHeight={toolbarHeight}
                panel={panel}
            >
                <Stack gap="lg">
                    {tagView === null ? (
                        <Center h={160}>
                            <Loader size="sm" color="brass" />
                        </Center>
                    ) : tagView === "map" ? (
                        sections.map((section) => (
                            <TagMapSection
                                key={section.scope}
                                filters={mapFiltersFor(section.scope)}
                                seed={seed}
                                onChange={apply}
                                filtered={chips.length > 0}
                                heading={section.heading}
                                empty={section.empty}
                            />
                        ))
                    ) : (
                        sections.map((section) => (
                            <TagBrowseList
                                key={section.scope}
                                filters={filtersFor(section.scope)}
                                view={tagView satisfies Exclude<TagView, "map">}
                                onSort={sortBy}
                                // Your own vocabulary is always yours to curate; the library's is the
                                // administrator's (§6).
                                curator={section.scope === "private" || hasScope("admin")}
                                onDone={setDone}
                                filtered={chips.length > 0}
                                unlimited={askedByMark !== null || onlyKeywords}
                                onlyMark={askedByMark}
                                gridHref={(tagIds) => tagGridHref(kind, view, tagIds)}
                                heading={section.heading}
                                empty={section.empty}
                            />
                        ))
                    )}
                </Stack>
            </FilterOverlay>

            <Drawer
                opened={filtersOpen && !wide}
                onClose={filterSwitch.close}
                title="Filter and sort"
                position="bottom"
                size="fit-content"
                styles={{ content: { maxHeight: "88dvh", overflowY: "auto" } }}
            >
                <Stack gap="lg">
                    {drawerOrder}
                    {panel}
                </Stack>
            </Drawer>
        </Stack>
    );
};
