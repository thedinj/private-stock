"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Alert, Button, Group, SegmentedControl, Select, Stack, Switch, Text } from "@mantine/core";

import {
    tagBrowseHasSchema,
    tagBrowsePictureSchema,
    tagBrowseSortSchema,
    type TagBrowseSort,
    type TagScope,
} from "@private-stock/core";

import { useAuth } from "@/lib/api/AuthProvider";
import { favoriteTagsHref } from "@/lib/libraryQuery";
import { useTagSeed } from "@/lib/useTagSeed";
import {
    defineView,
    enumField,
    flagField,
    textField,
    useUrlSearch,
    useUrlView,
} from "@/lib/urlView";
import { TOUCH_SEGMENTS } from "@/lib/touchSegments";
import {
    BROWSE_TOUCH_HEIGHT,
    BrowseToolbar,
    useBrowseWide,
} from "@/components/browse/BrowseToolbar";
import {
    BROWSE_LAYOUTS,
    RowsTilesSwitch,
    type BrowseLayout,
} from "@/components/browse/RowsTilesSwitch";
import { PagePlate } from "@/components/shell/PagePlate";
import { SearchInput } from "@/components/SearchInput";

import { TagBrowseList } from "./TagBrowseList";

/**
 * A facet to look through: Performers, Sources or Keywords (§6 "Tags").
 *
 * One component for the three pages because they differ only in the facet and in how many
 * systems they show. Keywords is the one facet that can be private, so it lists yours first --
 * the ones you made for yourself are the ones you came for -- and then the library's.
 *
 * Search and sort are shared across both lists on that page: two search boxes one above the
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

const SORTS: { value: TagBrowseSort; label: string }[] = [
    { value: "count", label: "Most videos" },
    { value: "name", label: "A–Z" },
    { value: "recent", label: "Recently tagged" },
];

/** Whose choice a tag's picture is (§6 "A tag's picture"). */
const PICTURES = ["any", ...tagBrowsePictureSchema.options] as const;
const PICTURE_CHOICES = [
    { value: "any", label: "Any" },
    { value: "video", label: "Chosen: video" },
    { value: "photo", label: "Chosen: photo" },
    { value: "auto", label: "Automatic" },
] satisfies { value: (typeof PICTURES)[number]; label: string }[];

/** Which kinds of item a tag is on; clips count as neither (§6 "Tags"). */
const HAS = ["any", ...tagBrowseHasSchema.options] as const;
const HAS_CHOICES = [
    { value: "any", label: "Any" },
    { value: "both", label: "Videos and photos" },
    { value: "video", label: "Only videos" },
    { value: "photo", label: "Only photos" },
] satisfies { value: (typeof HAS)[number]; label: string }[];

/**
 * A labelled choice among the filters: segments where there is room, and a dropdown on a phone,
 * which four labels do not fit across.
 */
interface FilterChoiceProps {
    label: string;
    value: string;
    onChange: (value: string | null) => void;
    data: { value: string; label: string }[];
    wide: boolean;
}

const FilterChoice: React.FC<FilterChoiceProps> = ({ label, value, onChange, data, wide }) =>
    wide ? (
        <Group gap="xs">
            <Text size="sm">{label}</Text>
            <SegmentedControl
                value={value}
                onChange={onChange}
                data={data}
                aria-label={label}
                color="brass"
                size="sm"
            />
        </Group>
    ) : (
        <Select
            label={label}
            value={value}
            onChange={onChange}
            data={data}
            allowDeselect={false}
            w="100%"
            styles={{ input: { height: BROWSE_TOUCH_HEIGHT } }}
        />
    );

/**
 * The search and sort, in the address (§14b), beside the `seed` that `useTagSeed` already keeps
 * there. Held in component state, opening a performer and coming back lost both, and the list
 * behind them; the address also lets the profile's back link and the sidebar return here.
 */
const browseFields = {
    search: textField("q"),
    sort: enumField("sort", tagBrowseSortSchema.options, "count"),
    /**
     * Only the viewer's favourites (§6 "Favourite tags"). A filter rather than pinning them to
     * the top: somebody with three hundred favourite performers would otherwise scroll past
     * all of them to reach anybody else.
     */
    favorite: flagField("favorite"),
    /** Which pictures somebody chose, and which still need choosing. */
    picture: enumField("picture", PICTURES, "any"),
    has: enumField("has", HAS, "any"),
    /**
     * Rows show a tag's range, tiles its face. Rows by default: a facet of hundreds scans
     * down a list faster than across a wall of cards (§6 "Tags").
     */
    layout: enumField("layout", BROWSE_LAYOUTS, "rows"),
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
    const browseView = useMemo(() => defineView(pathname, browseFields), [pathname]);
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
    const picture = view.picture === "any" ? undefined : view.picture;
    const applyPicture = (value: string | null) =>
        apply({ picture: PICTURES.find((choice) => choice === value) ?? "any" });
    const has = view.has === "any" ? undefined : view.has;
    const applyHas = (value: string | null) =>
        apply({ has: HAS.find((choice) => choice === value) ?? "any" });
    const filterCount = [view.favorite, picture, has].filter(Boolean).length;
    // Folded away unless the address arrived with one on: a list narrowed by something out of
    // sight reads as a list with things missing.
    const [filtersOpen, setFiltersOpen] = useState(filterCount > 0);

    return (
        <Stack gap="lg">
            <PagePlate eyebrow={eyebrow} title={title} lede={lede} />

            <BrowseToolbar>
                <SearchInput
                    placeholder={`Find ${title.toLowerCase()}`}
                    value={search}
                    onChange={setSearch}
                    w={wide ? 240 : "100%"}
                    styles={wide ? undefined : { input: { height: BROWSE_TOUCH_HEIGHT } }}
                    aria-label={`Find ${title.toLowerCase()}`}
                />
                <SegmentedControl
                    value={sort}
                    onChange={(value) => apply({ sort: tagBrowseSortSchema.parse(value) })}
                    data={SORTS}
                    color="brass"
                    size="sm"
                    fullWidth={!wide}
                    styles={wide ? undefined : TOUCH_SEGMENTS}
                />
                {!fixedLayout && (
                    <RowsTilesSwitch
                        value={view.layout}
                        onChange={(next) => apply({ layout: next })}
                        touch={!wide}
                    />
                )}
                <Button
                    variant={filterCount > 0 ? "light" : "subtle"}
                    color="brass"
                    size="sm"
                    mih={wide ? undefined : BROWSE_TOUCH_HEIGHT}
                    aria-expanded={filtersOpen}
                    onClick={() => setFiltersOpen((open) => !open)}
                >
                    {filterCount > 0 ? `Filters (${filterCount})` : "Filters"}
                </Button>
                {/* New pictures, not a new order: the rows stay where they are and only the
                    strips and tiles change, which is the difference between refreshing a view and
                    losing your place in it. Not offered for performers' tiles: a tile shows the
                    tag's own picture where it has one, and most performers have a portrait, so the
                    button would change the odd card at best. */}
                {!(kind === "performer" && layout === "tiles") && (
                    <Button variant="subtle" color="brass" size="sm" onClick={reshuffle}>
                        Reshuffle pictures
                    </Button>
                )}
                {filtersOpen && (
                    <Group gap="md" w="100%">
                        {/* Oxblood, the heart's colour, as the library's "Favourites only" is. */}
                        <Switch
                            label="Favourites only"
                            color="oxblood"
                            checked={view.favorite}
                            onChange={(event) => apply({ favorite: event.currentTarget.checked })}
                        />
                        {/* Everything any of them is in, as one grid: the library's Favourites
                            chip for this facet, already on (§14e). Offered once the list is
                            narrowed to favourites, which is when "all of these, together" is the
                            next question. */}
                        {view.favorite && (
                            <Button
                                component={Link}
                                href={favoriteTagsHref(kind)}
                                variant="subtle"
                                color="oxblood"
                                size="sm"
                            >
                                See their items
                            </Button>
                        )}
                        <FilterChoice
                            label="Has"
                            value={view.has}
                            onChange={applyHas}
                            data={HAS_CHOICES}
                            wide={wide}
                        />
                        <FilterChoice
                            label="Picture"
                            value={view.picture}
                            onChange={applyPicture}
                            data={PICTURE_CHOICES}
                            wide={wide}
                        />
                    </Group>
                )}
            </BrowseToolbar>

            {/* One line, cleared by the next action -- the management page's reason: every
                change from a row's menu is retroactive, and the count is the evidence. */}
            {done && (
                <Alert variant="light" color="brass" onClose={() => setDone(null)} withCloseButton>
                    {done}
                </Alert>
            )}

            <Stack gap="xl">
                {sections.map((section) => (
                    <TagBrowseList
                        key={section.scope}
                        kind={kind}
                        scope={section.scope}
                        search={view.search.trim()}
                        sort={sort}
                        favorite={view.favorite}
                        picture={picture}
                        has={has}
                        layout={layout}
                        seed={seed}
                        // Your own vocabulary is always yours to curate; the library's is the
                        // administrator's (§6).
                        curator={section.scope === "private" || hasScope("admin")}
                        onDone={setDone}
                        heading={section.heading}
                        empty={section.empty}
                    />
                ))}
            </Stack>
        </Stack>
    );
};
