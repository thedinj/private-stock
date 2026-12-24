"use client";

import { usePathname, useSearchParams } from "next/navigation";

import { compareCollectionNames } from "@private-stock/core";
import {
    ClipGlyph,
    ClockGlyph,
    FolderGlyph,
    GearGlyph,
    HomeGlyph,
    InsightsGlyph,
    KeywordGlyph,
    LibraryGlyph,
    ListGlyph,
    PeopleGlyph,
    PerformerGlyph,
    ReelGlyph,
    ReviewGlyph,
    ScissorsGlyph,
    SlidersGlyph,
    SourceGlyph,
    StillGlyph,
    ViewGlyph,
    WrenchGlyph,
    type GlyphProps,
} from "@/components/media/Glyph";
import { roomRuns } from "@/lib/activeDomain";
import { useAuth } from "@/lib/api/AuthProvider";
import { useLibraries } from "@/lib/api/libraries";
import { usePlaylists } from "@/lib/api/playlists";
import { useReviewPasses } from "@/lib/api/reviewPasses";
import { useSamePersonWaiting } from "@/lib/api/samePerson";
import { useSavedFilters } from "@/lib/api/savedFilters";
import { facetLabelPlural } from "@/lib/facetLabels";
import { parseView, savedFilterHref } from "@/lib/libraryQuery";
import {
    FIRST_LIBRARY_QUERY,
    forgetLastLibrarySearch,
    useLastLibrarySearch,
    useRememberedHref,
    useRememberedSectionHref,
    useRememberedTagNames,
} from "@/lib/rememberedPages";
import { summarizeSearch } from "@/lib/searchSummary";

/**
 * Where the app can take you, said once (§14 "The menu").
 *
 * The strip on a wide screen, the bar on a phone and the header search all read this, so a page
 * added here is in all three and they cannot list different ones.
 */

export interface AppPage {
    key: string;
    label: string;
    href: string;
    active: boolean;
    /** A second line: what the last search was. */
    detail?: string;
    /** Small print at the row's end: a playlist's size. */
    note?: string;
    Glyph: React.FC<GlyphProps>;
    /** Rows of one group stand together, with a line where it changes. */
    group?: string;
    /** Drops the row, for one that can be dropped. */
    onForget?: () => void;
}

export interface AppSection {
    key: string;
    label: string;
    /** Where one press goes. */
    href: string;
    Glyph: React.FC<GlyphProps>;
    /** Somewhere in the section, a tag's or a reel's own page included. */
    active: boolean;
    /** On one of its lists, so a press has nowhere to go and opens `pages` instead. */
    here: boolean;
    /** Offered as a list only when there is more than one. */
    pages: AppPage[];
    /** Something waiting there, in a figure and in words. */
    waiting?: { count: number; label: string };
}

const STUDIO_KINDS = ["capture", "clip"];
const STILLS_HREF = "/?view=grid&kind=capture";

export const useAppSections = (): AppSection[] => {
    // Read from the URL rather than held in state: it is already the source of truth for the
    // view (§14), and a second copy would be wrong every time someone used the back button.
    const pathname = usePathname();
    const params = useSearchParams();
    const { hasScope } = useAuth();
    const isAdmin = hasScope("admin");

    const collectionsHref = useRememberedHref("/collections");
    const reviewHref = useRememberedSectionHref("review");
    const reelsHref = useRememberedHref("/reels");
    const performersHref = useRememberedHref("/tags/performers");
    const sourcesHref = useRememberedHref("/tags/sources");
    const keywordsHref = useRememberedHref("/tags/keywords");
    const manageHref = useRememberedHref("/tags/manage");

    const lastSearch = useLastLibrarySearch();
    const tagNames = useRememberedTagNames();
    const { data: libraries } = useLibraries();
    const { data: savedFilters } = useSavedFilters();
    const { data: playlists } = usePlaylists();
    const { data: reviewPasses } = useReviewPasses();
    const { data: samePerson } = useSamePersonWaiting(isAdmin && roomRuns("faces"));

    /**
     * `/` is the front door; `/?view=…` or a named root is the library, and the library's Stills
     * and Clips tabs belong to Studio. One path, so the pathname alone cannot tell them apart.
     */
    const kind = params.get("kind");
    const root = params.get("root");
    const onGrid = pathname === "/" && Boolean(root || params.get("view"));
    const inStudioTab = onGrid && kind !== null && STUDIO_KINDS.includes(kind);
    const inLibrary = onGrid && !inStudioTab;

    /** The search the library was left at, in a few words; null when there is none (§14b). */
    const lastSearchSummary =
        lastSearch === null
            ? null
            : summarizeSearch(parseView(new URLSearchParams(lastSearch)), {
                  tag: (id) => tagNames[id],
                  root: (id) => libraries?.libraries.find((library) => library.id === id)?.label,
                  savedFilter: (id) =>
                      savedFilters?.filters.find((filter) => filter.id === id)?.name,
                  reviewPass: (id) => reviewPasses?.passes.find((pass) => pass.id === id)?.name,
              });
    const onLastSearch =
        lastSearch !== null && pathname === "/" && params.toString() === lastSearch;

    // Listed only when there is more than one: a single library named twice, once as "Library"
    // and once as itself, looks like a duplicate.
    const roots = (libraries?.libraries.length ?? 0) > 1 ? (libraries?.libraries ?? []) : [];

    /**
     * The pinned few, both kinds in one list (§14c), by name: the only order a reader can
     * predict across two sequences. `pinned` is resolved per viewer by the server. A view whose
     * stored query can no longer be read is marked rather than hidden, which would look like
     * data loss.
     */
    const pinned: AppPage[] = [
        ...(savedFilters?.filters ?? [])
            .filter((filter) => filter.pinned)
            .map((filter) => ({
                key: `filter:${filter.id}`,
                label: filter.name,
                href: savedFilterHref(filter),
                active: params.get("filter") === filter.id,
                note: filter.query === null ? "can’t be read" : undefined,
                Glyph: ViewGlyph,
                group: "pinned",
            })),
        ...(playlists?.playlists ?? [])
            .filter((playlist) => playlist.pinned)
            .map((playlist) => ({
                key: `playlist:${playlist.id}`,
                label: playlist.name,
                href: `/playlists/${playlist.id}`,
                active: pathname === `/playlists/${playlist.id}`,
                note: playlist.itemCount.toLocaleString(),
                Glyph: ListGlyph,
                group: "pinned",
            })),
    ].sort((left, right) => compareCollectionNames(left.label, right.label));

    const page = (
        key: string,
        label: string,
        href: string,
        active: boolean,
        Glyph: React.FC<GlyphProps>
    ): AppPage => ({
        Glyph,
        key,
        label,
        href,
        active,
    });

    const waiting = samePerson?.waiting ?? 0;

    const libraryPages: AppPage[] = [
        page(
            "library",
            "Library",
            `/?${FIRST_LIBRARY_QUERY}`,
            inLibrary && !onLastSearch && root === null,
            LibraryGlyph
        ),
        ...(lastSearch !== null && lastSearchSummary !== null
            ? [
                  {
                      ...page("last", "Last search", `/?${lastSearch}`, onLastSearch, ClockGlyph),
                      detail: lastSearchSummary,
                      onForget: forgetLastLibrarySearch,
                  },
              ]
            : []),
        ...roots.map((library) => ({
            ...page(
                `root:${library.id}`,
                library.label,
                `/?root=${encodeURIComponent(library.id)}`,
                root === library.id && !onLastSearch,
                FolderGlyph
            ),
            group: "libraries",
        })),
    ];

    const playlistPages: AppPage[] = [
        {
            ...page(
                "collections",
                "All views & playlists",
                collectionsHref,
                pathname === "/collections",
                ListGlyph
            ),
            // Absent until both lists are in: a 0 that corrects itself reads as
            // something just found.
            note:
                playlists && savedFilters
                    ? (playlists.playlists.length + savedFilters.filters.length).toLocaleString()
                    : undefined,
        },
        ...pinned,
    ];

    return [
        {
            key: "library",
            label: "Library",
            // As it opens, not where it was left: "Last search" is the way back to that (§14b).
            href: `/?${FIRST_LIBRARY_QUERY}`,
            Glyph: LibraryGlyph,
            active: inLibrary,
            here: inLibrary,
            pages: libraryPages,
        },
        {
            key: "playlists",
            label: "Playlists",
            href: collectionsHref,
            Glyph: ListGlyph,
            active: pathname === "/collections" || pathname.startsWith("/playlists"),
            here: pathname === "/collections",
            pages: playlistPages,
        },
        {
            key: "studio",
            label: "Studio",
            // Its first page, as Tags opens on its own.
            href: STILLS_HREF,
            Glyph: ScissorsGlyph,
            active:
                inStudioTab ||
                ["/reels", "/clips", "/captures"].some((path) => pathname.startsWith(path)),
            here: inStudioTab || pathname === "/reels",
            pages: [
                page("stills", "Stills", STILLS_HREF, onGrid && kind === "capture", StillGlyph),
                page(
                    "clips",
                    "Clips",
                    "/?view=grid&kind=clip",
                    onGrid && kind === "clip",
                    ClipGlyph
                ),
                page("reels", "Reels", reelsHref, pathname.startsWith("/reels"), ReelGlyph),
            ],
        },
        {
            key: "tags",
            label: "Tags",
            href: performersHref,
            Glyph: KeywordGlyph,
            active: pathname.startsWith("/tags"),
            here: ["/tags/performers", "/tags/sources", "/tags/keywords", "/tags/manage"].includes(
                pathname
            ),
            pages: [
                page(
                    "performers",
                    facetLabelPlural("performer"),
                    performersHref,
                    pathname === "/tags/performers",
                    PerformerGlyph
                ),
                page(
                    "sources",
                    facetLabelPlural("source"),
                    sourcesHref,
                    pathname === "/tags/sources",
                    SourceGlyph
                ),
                page(
                    "keywords",
                    facetLabelPlural("tag"),
                    keywordsHref,
                    pathname === "/tags/keywords",
                    KeywordGlyph
                ),
                {
                    ...page(
                        "manage",
                        "Manage tags",
                        manageHref,
                        pathname === "/tags/manage",
                        SlidersGlyph
                    ),
                    group: "upkeep",
                },
            ],
        },
        // Sorting is much of the work here, so it stands with the places rather than with the
        // upkeep behind your initial (§12c). A phone's bar has no room for it.
        ...(isAdmin
            ? [
                  {
                      key: "review",
                      label: "Review",
                      href: reviewHref,
                      Glyph: ReviewGlyph,
                      active: pathname.startsWith("/review"),
                      here: false,
                      pages: [],
                      waiting:
                          waiting > 0
                              ? { count: waiting, label: "performers who may be one person" }
                              : undefined,
                  },
              ]
            : []),
        {
            key: "insights",
            label: "Insights",
            href: "/insights",
            Glyph: InsightsGlyph,
            active: pathname === "/insights",
            here: false,
            pages: [],
        },
    ];
};

/** The upkeep an administrator does, Review apart, behind your initial and in the search. */
export const UPKEEP_PAGES = [
    { href: "/admin/libraries", label: "Libraries", Glyph: FolderGlyph },
    { href: "/admin/processing", label: "Processing", Glyph: GearGlyph },
    { href: "/admin/household", label: "Household", Glyph: PeopleGlyph },
];

/** Everywhere the header search can go by name: every page, and every view and playlist. */
export const useDestinations = (): AppPage[] => {
    const sections = useAppSections();
    const { hasScope } = useAuth();
    const { data: savedFilters } = useSavedFilters();
    const { data: playlists } = usePlaylists();

    const plain = (label: string, href: string, Glyph: React.FC<GlyphProps>): AppPage => ({
        Glyph,
        key: href,
        label,
        href,
        active: false,
    });
    const pages = sections.flatMap((section) =>
        section.pages.length > 0
            ? section.pages.filter((page) => !/^(filter|playlist):/.test(page.key))
            : [{ ...plain(section.label, section.href, section.Glyph), key: section.key }]
    );

    return [
        plain("Home", "/", HomeGlyph),
        ...pages,
        plain("Utilities", "/utilities", WrenchGlyph),
        ...(hasScope("admin")
            ? UPKEEP_PAGES.map(({ label, href, Glyph }) => plain(label, href, Glyph))
            : []),
        plain("Account settings", "/account", PerformerGlyph),
        // All of them, not the pinned few: finding one by name is what the box is for.
        ...(savedFilters?.filters ?? []).map((filter) => ({
            ...plain(filter.name, savedFilterHref(filter), ViewGlyph),
            key: `filter:${filter.id}`,
        })),
        ...(playlists?.playlists ?? []).map((playlist) => ({
            ...plain(playlist.name, `/playlists/${playlist.id}`, ListGlyph),
            key: `playlist:${playlist.id}`,
        })),
    ];
};
