"use client";

import { useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import {
    Alert,
    Box,
    Button,
    Center,
    Drawer,
    Group,
    Loader,
    SegmentedControl,
    Select,
    Stack,
} from "@mantine/core";
import { useDisclosure, useElementSize } from "@mantine/hooks";

import {
    sortDirectionSchema,
    tagBrowseNaturalDirection,
    tagBrowseSortSchema,
    type SortDirection,
    type TagBrowseSort,
    type TagMapQuery,
    type TagScope,
} from "@private-stock/core";

import { useAuth } from "@/lib/api/AuthProvider";
import { useTagBrowse, useTagMap, type TagBrowseFilters } from "@/lib/api/tags";
import {
    activeTagFilters,
    answered,
    NO_TAG_FILTERS,
    TAG_SORTS,
    tagBrowseFields,
    tagGridHref,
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
import { FilterChips } from "@/components/library/FilterChips";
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
 * The library's frame: the order in a pinned row, the filters in a column beside the list -- a
 * drawer on a phone -- and a chip for each one on. All of it is in the address (§14b), so opening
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
    const { sort } = view;
    // The same 300ms the library search and the vocabulary table use.
    const [search, setSearch] = useUrlSearch(
        view.search,
        (settled) => apply({ search: settled }),
        300
    );
    const [done, setDone] = useState<string | null>(null);
    const wide = useBrowseWide();
    const [tagView, chooseView] = useTagView(kind);
    const [filtersOpen, filterDrawer] = useDisclosure(false);
    const { ref: toolbarRef, height: toolbarHeight } = useElementSize();
    const chips = activeTagFilters(view);
    const searchTerm = view.search.trim();
    const onlyFavorites = view.favorite === "yes" && chips.length === 1 && !searchTerm;

    const mapFiltersFor = (scope: TagScope): TagMapQuery => ({
        kind,
        scope,
        search: searchTerm || undefined,
        favorite: answered(view.favorite),
        picture: view.picture === "any" ? undefined : view.picture,
        sharpness: view.sharpness,
        videos: answered(view.videos),
        photos: answered(view.photos),
        clips: answered(view.clips),
        size: view.size,
        rating: view.rating,
    });
    const filtersFor = (scope: TagScope): TagBrowseFilters => ({
        ...mapFiltersFor(scope),
        sort,
        direction: sort === "random" ? undefined : (view.direction ?? undefined),
        seed,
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

    const orderControls = (
        <>
            <Select
                aria-label="Sort by"
                value={sort}
                // A new order starts in its own direction: "Fewest" carried over would be "A–Z".
                onChange={(value) =>
                    apply({ sort: tagBrowseSortSchema.parse(value), direction: null })
                }
                data={tagBrowseSortSchema.options.map((value) => ({
                    value,
                    label: TAG_SORTS[value].label,
                }))}
                allowDeselect={false}
                w={wide ? 190 : "100%"}
                styles={wide ? undefined : { input: { height: BROWSE_TOUCH_HEIGHT } }}
            />
            {directions && (
                <SegmentedControl
                    aria-label="Order"
                    value={view.direction ?? tagBrowseNaturalDirection(sort)}
                    onChange={(value) => {
                        const direction = sortDirectionSchema.parse(value);

                        apply({
                            direction:
                                direction === tagBrowseNaturalDirection(sort) ? null : direction,
                        });
                    }}
                    data={[
                        { value: "asc", label: directions[0] },
                        { value: "desc", label: directions[1] },
                    ]}
                    size="sm"
                    fullWidth={!wide}
                    styles={wide ? undefined : TOUCH_SEGMENTS}
                />
            )}
        </>
    );

    const panel = <TagFilterPanel view={view} onChange={apply} counts={counts} touch={!wide} />;

    return (
        <Stack gap="lg" __vars={{ "--tags-toolbar-h": `${toolbarHeight}px` }}>
            <PagePlate eyebrow={eyebrow} title={title} lede={lede} />

            <BrowseToolbar rootRef={toolbarRef}>
                <SearchInput
                    placeholder={`Find ${title.toLowerCase()}`}
                    value={search}
                    onChange={setSearch}
                    w={wide ? 240 : "100%"}
                    styles={wide ? undefined : { input: { height: BROWSE_TOUCH_HEIGHT } }}
                    aria-label={`Find ${title.toLowerCase()}`}
                />
                {wide && orderControls}
                {tagView && (
                    <SegmentedControl
                        aria-label="View"
                        value={tagView}
                        onChange={(next) =>
                            chooseView(TAG_VIEWS.find((v) => v === next) ?? tagView)
                        }
                        data={TAG_VIEWS.map((value) => ({ value, label: TAG_VIEW_LABELS[value] }))}
                        color="brass"
                        size="sm"
                        fullWidth={!wide}
                        styles={wide ? undefined : TOUCH_SEGMENTS}
                    />
                )}
                {!wide && (
                    <Button
                        variant={chips.length > 0 ? "light" : "default"}
                        color="brass"
                        mih={BROWSE_TOUCH_HEIGHT}
                        onClick={filterDrawer.open}
                    >
                        {chips.length > 0 ? `Filter and sort (${chips.length})` : "Filter and sort"}
                    </Button>
                )}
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

            <Group align="flex-start" gap="lg" wrap="nowrap">
                {wide && <Box className={classes.filterColumn}>{panel}</Box>}

                <Stack gap="lg" style={{ flex: 1, minWidth: 0 }}>
                    <FilterChips
                        filters={chips.map((chip) => ({
                            id: chip.id,
                            label: chip.label,
                            onRemove: () => apply(chip.clear),
                        }))}
                        onClearAll={() => apply(NO_TAG_FILTERS)}
                    />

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
                                onlyFavorites={onlyFavorites}
                                gridHref={(tagIds) => tagGridHref(kind, view, tagIds)}
                                heading={section.heading}
                                empty={section.empty}
                            />
                        ))
                    )}
                </Stack>
            </Group>

            <Drawer
                opened={filtersOpen && !wide}
                onClose={filterDrawer.close}
                title="Filter and sort"
                position="bottom"
                size="fit-content"
                styles={{ content: { maxHeight: "88dvh", overflowY: "auto" } }}
            >
                <Stack gap="lg">
                    <Stack gap="sm">{orderControls}</Stack>
                    {panel}
                </Stack>
            </Drawer>
        </Stack>
    );
};
