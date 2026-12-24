import { describe, expect, it } from "vitest";

import { libraryViewAt, searchHref, searchScope, widerSearchHref } from "./headerSearch";
import { DEFAULT_VIEW, parseView, type LibraryView } from "./libraryQuery";

const viewOf = (href: string | null) => parseView(new URLSearchParams(href!.split("?")[1]));

const filtered: LibraryView = {
    ...DEFAULT_VIEW,
    mode: "grid",
    kind: "image",
    sort: "title",
    minRating: 3,
    search: "beach",
    page: 4,
};

describe("libraryViewAt", () => {
    it("is the view in the library, and null on the front door and other pages", () => {
        expect(libraryViewAt("/", new URLSearchParams("view=grid&search=a"))?.search).toBe("a");
        expect(libraryViewAt("/", new URLSearchParams())).toBeNull();
        expect(libraryViewAt("/tags/performers", new URLSearchParams("view=grid"))).toBeNull();
    });
});

describe("searchScope", () => {
    it("names the tab in the library, and the library elsewhere", () => {
        expect(searchScope(filtered)).toBe("these photos");
        expect(searchScope(null)).toBe("the library");
    });
});

describe("searchHref", () => {
    it("asks a clean library from elsewhere, best match first", () => {
        const view = viewOf(searchHref(null, "  beach day "));

        expect(view).toEqual({
            ...DEFAULT_VIEW,
            mode: "grid",
            sort: "relevance",
            search: "beach day",
        });
    });

    it("goes nowhere from elsewhere with nothing typed", () => {
        expect(searchHref(null, "   ")).toBeNull();
    });

    it("replaces the words in the library and keeps the rest, from the first page", () => {
        expect(viewOf(searchHref(filtered, "dog"))).toEqual({
            ...filtered,
            search: "dog",
            page: 0,
        });
    });

    it("ends the search in the library with nothing typed", () => {
        expect(viewOf(searchHref(filtered, " "))).toEqual({ ...filtered, search: "", page: 0 });
    });

    it("leaves a saved view when the search was all that narrowed it", () => {
        const view: LibraryView = {
            ...DEFAULT_VIEW,
            mode: "grid",
            filterId: "saved",
            search: "beach",
        };

        expect(viewOf(searchHref(view, "")).filterId).toBeNull();
        expect(viewOf(searchHref(view, "dog")).filterId).toBe("saved");
    });

    it("cuts a long paste to what the server accepts", () => {
        expect(viewOf(searchHref(null, "a".repeat(500))).search).toHaveLength(200);
    });
});

describe("widerSearchHref", () => {
    it("keeps the words, tab and order, and drops the filters", () => {
        expect(viewOf(widerSearchHref(filtered, "dog"))).toEqual({
            ...filtered,
            minRating: null,
            search: "dog",
            page: 0,
        });
    });

    it("is not offered with no filters to drop, no words, or outside the library", () => {
        expect(widerSearchHref({ ...filtered, minRating: null }, "dog")).toBeNull();
        expect(widerSearchHref(filtered, "")).toBeNull();
        expect(widerSearchHref(null, "dog")).toBeNull();
    });
});
