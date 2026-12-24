import {
    clearFilters,
    DEFAULT_VIEW,
    hasClearableFilters,
    leaveViewIfEmpty,
    parseView,
    viewToParams,
    type LibraryView,
} from "@/lib/libraryQuery";

/**
 * The header search (§14 "The header search"): the app's one search of the library. In the library
 * it narrows the view on screen; from any other page it asks the whole library.
 */

/** The server's cap on a search, here so a long paste lands as a search rather than a 400. */
const MAX_TEXT = 200;

/** What each tab holds, in the words that say what a search will look through. */
const SEARCHED: Record<LibraryView["kind"], string> = {
    video: "videos",
    image: "photos",
    clip: "clips",
    capture: "stills",
    all: "items",
};

/** What Enter searches, as an ending to "Search" and "Enter searches". */
export const searchScope = (view: LibraryView | null): string =>
    view === null ? "the library" : `these ${SEARCHED[view.kind]}`;

/** The library view an address shows, or null on every other page, the front door included. */
export const libraryViewAt = (pathname: string, params: URLSearchParams): LibraryView | null => {
    if (pathname !== "/") return null;

    const view = parseView(params);

    return view.mode === "room" ? null : view;
};

const cleaned = (typed: string): string => typed.trim().slice(0, MAX_TEXT);

const hrefOf = (view: LibraryView): string => {
    const params = viewToParams(view).toString();

    return params ? `/?${params}` : "/";
};

/**
 * Where Enter goes, or null when it has nowhere to go.
 *
 * In the library the words replace the ones the view had, and its tab, filters and order stay;
 * no words end the search. A new search looks everywhere again: narrowing where was about the
 * last words (§5c "Found through a performer"). From elsewhere it is a new question of a clean library, best match
 * first: newest first put a word glimpsed in a picture above the item with that name.
 */
export const searchHref = (view: LibraryView | null, typed: string): string | null => {
    const search = cleaned(typed);

    if (view !== null)
        return hrefOf(leaveViewIfEmpty({ ...view, search, searchIn: null, page: 0 }));
    if (search === "") return null;

    return hrefOf({ ...DEFAULT_VIEW, mode: "grid", sort: "relevance", search });
};

/**
 * The same words without the view's other filters, on the same tab, or null when there are none
 * to drop. "Clear filters" drops the words too, so it is not a way to this.
 */
export const widerSearchHref = (view: LibraryView | null, typed: string): string | null => {
    const search = cleaned(typed);

    if (view === null || search === "" || !hasClearableFilters({ ...view, search: "" })) {
        return null;
    }

    return hrefOf({ ...clearFilters(view), search });
};
