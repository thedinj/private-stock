"use client";

import { useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { Alert, Box, Button, Drawer, Group, SegmentedControl, Select, Stack } from "@mantine/core";
import { useDisclosure, useElementSize } from "@mantine/hooks";

import {
    sortDirectionSchema,
    tagBrowseNaturalDirection,
    tagBrowseSortSchema,
    type TagScope,
} from "@private-stock/core";

import { useAuth } from "@/lib/api/AuthProvider";
import { useTagBrowse, type TagBrowseFilters } from "@/lib/api/tags";
import {
    activeTagFilters,
    answered,
    NO_TAG_FILTERS,
    TAG_SORTS,
    tagBrowseFields,
    tagGridHref,
} from "@/lib/tagBrowseView";
import { useTagSeed } from "@/lib/useTagSeed";
import { defineView, useUrlSearch, useUrlView } from "@/lib/urlView";
import { TOUCH_SEGMENTS } from "@/lib/touchSegments";
import {
    BROWSE_TOUCH_HEIGHT,
    BrowseToolbar,
    useBrowseWide,
} from "@/components/browse/BrowseToolbar";
import { RowsTilesSwitch, type BrowseLayout } from "@/components/browse/RowsTilesSwitch";
import { FilterChips } from "@/components/library/FilterChips";
import { PagePlate } from "@/components/shell/PagePlate";
import { SearchInput } from "@/components/SearchInput";

import { TagBrowseList } from "./TagBrowseList";
import classes from "./TagBrowsePage.module.scss";
import { TagFilterPanel } from "./TagFilterPanel";

/**
 * A facet to look through: Performers, Sources or Keywords (§6 "Tags").
 *
 * One component for the three pages because they differ only in the facet and in how many
 * systems they show. Keywords is the one facet that can be private, so it lists yours first --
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
    /**
     * One layout and no switch. Performers are always tiles: people are known by face, and a
     * portrait at tile size says more than a name beside a strip.
     */
    layout?: BrowseLayout;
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
    layout: fixedLayout,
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
    const layout = fixedLayout ?? view.layout;
    const [filtersOpen, filterDrawer] = useDisclosure(false);
    const { ref: toolbarRef, height: toolbarHeight } = useElementSize();
    const chips = activeTagFilters(view);
    const searchTerm = view.search.trim();
    const onlyFavorites = view.favorite && chips.length === 1 && !searchTerm;

    const filtersFor = (scope: TagScope): TagBrowseFilters => ({
        kind,
        scope,
        search: searchTerm || undefined,
        sort,
        direction: sort === "random" ? undefined : (view.direction ?? undefined),
        seed,
        favorite: view.favorite,
        picture: view.picture === "any" ? undefined : view.picture,
        videos: answered(view.videos),
        photos: answered(view.photos),
        clips: answered(view.clips),
        size: view.size,
        rating: view.rating,
    });
    // The lists' own queries, read again for the panel's counts: same keys, so no more requests.
    const has = (scope: TagScope) => sections.some((section) => section.scope === scope);
    const shared = useTagBrowse(filtersFor("public"), has("public"));
    const own = useTagBrowse(filtersFor("private"), has("private"));
    const counts = addCounts([shared.data?.pages[0]?.counts, own.data?.pages[0]?.counts]);

    const { directions } = TAG_SORTS[sort];
    // New pictures. Under the shuffle the same seed is the order too, so there it reshuffles that;
    // otherwise the rows stay where they are, which is the difference between refreshing a view
    // and losing your place in it. Not offered for performers' tiles in any other order: a tile
    // shows the tag's own picture, and most performers have one.
    const reshuffleLabel =
        sort === "random"
            ? "Reshuffle"
            : kind === "performer" && layout === "tiles"
              ? null
              : "Reshuffle pictures";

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
                {!fixedLayout && (
                    <RowsTilesSwitch
                        value={view.layout}
                        onChange={(next) => apply({ layout: next })}
                        touch={!wide}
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

                    {sections.map((section) => (
                        <TagBrowseList
                            key={section.scope}
                            filters={filtersFor(section.scope)}
                            layout={layout}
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
                    ))}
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
