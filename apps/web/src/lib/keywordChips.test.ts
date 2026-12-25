import { describe, expect, it } from "vitest";

import { activeFilters } from "./activeFilters";
import { keywordChips, keywordsOnCarriers } from "./keywordChips";
import { cyclePick, describedGroups, pickState, type KeywordPicks } from "./keywordPicks";
import {
    DEFAULT_VIEW,
    clearFilters,
    keywordReach,
    matchesSavedQuery,
    parseView,
    viewToParams,
    viewToRequestParams,
    viewToSavedQuery,
    type LibraryView,
} from "./libraryQuery";
import { searchReachesKeywords } from "./searchScope";

const inUse = (tagId: string, uses: number, own = false) => ({
    tagId,
    name: tagId,
    private: own,
    aliases: [],
    uses,
});

const carried = keywordsOnCarriers({
    performer: [inUse("red", 12), inUse("todo", 1)],
    source: [inUse("red", 1), inUse("low", 3)],
});

describe("the Keywords section's chips (§14e)", () => {
    const values = [
        { tagId: "beach", name: "beach", colorKey: null, private: false, uses: 95 },
        { tagId: "red", name: "red", colorKey: null, private: false, uses: 340 },
    ];
    const ids = (reach: "anywhere" | "items" | "carriers", picked: string[] = []) =>
        keywordChips(values, carried, reach, (id) => picked.includes(id)).map((chip) => chip.tagId);

    it("says whom a keyword is on, performers and sources in one line", () => {
        expect(carried.map(({ tagId, note }) => [tagId, note])).toEqual([
            ["red", "12 people · 1 source"],
            ["low", "3 sources"],
            ["todo", "1 person"],
        ]);
    });

    it("offers what each place could find", () => {
        expect(ids("items")).toEqual(["beach", "red"]);
        expect(ids("anywhere")).toEqual(["beach", "red", "low", "todo"]);
        expect(ids("carriers")).toEqual(["red", "low", "todo"]);
    });

    it("keeps a pick drawn, so it can be taken off", () => {
        expect(ids("carriers", ["beach"])).toEqual(["beach", "red", "low", "todo"]);
    });
});

describe("where keywords are looked for", () => {
    const picked: LibraryView = { ...DEFAULT_VIEW, tags: ["red"], keywordsOn: "anywhere" };

    it("is anywhere for a new pick, and the item for one from before", () => {
        expect(keywordReach(DEFAULT_VIEW, false)).toBe("anywhere");
        expect(keywordReach(parseView(new URLSearchParams("tags=red")), true)).toBe("items");
    });

    it("goes round through the address and a saved filter", () => {
        expect(parseView(viewToParams(picked)).keywordsOn).toBe("anywhere");
        expect(viewToSavedQuery(picked).keywordsOn).toBe("anywhere");
        expect(matchesSavedQuery(picked, viewToSavedQuery(picked))).toBe(true);
        expect(matchesSavedQuery(picked, viewToSavedQuery({ ...picked, keywordsOn: null }))).toBe(
            false
        );
    });

    it("is asked of the server only when there is a pick it could change", () => {
        const sent = (view: LibraryView) => viewToRequestParams(view).get("keywordsOn");

        expect(sent(picked)).toBe("anywhere");
        expect(sent({ ...picked, tags: [] })).toBeNull();
        expect(sent({ ...picked, keywordsOn: "items" })).toBeNull();
    });

    it("is said above the grid only when items are not looked at", () => {
        const names = {
            tag: (id: string) => id,
            root: () => undefined,
            reviewPass: () => undefined,
        };
        const chips = (view: LibraryView) =>
            activeFilters(view, names as never).map((filter) => filter.id);

        expect(chips(picked)).toEqual(["tags"]);
        expect(chips({ ...picked, keywordsOn: "carriers" })).toEqual(["tags", "keywordsOn"]);
        expect(clearFilters({ ...picked, keywordsOn: "carriers" }).keywordsOn).toBeNull();
    });
});

describe("a Tags page's keyword picks", () => {
    const none: KeywordPicks = { with: [], without: [], match: "all" };

    it("cycles with, without and off", () => {
        const once = cyclePick(none, "red");
        const twice = cyclePick(once, "red");

        expect(pickState(once, "red")).toBe("with");
        expect(pickState(twice, "red")).toBe("without");
        expect(cyclePick(twice, "red")).toEqual(none);
    });

    it("becomes the library's groups, none meaning not any one of them", () => {
        expect(describedGroups("performer", none)).toEqual([]);
        expect(
            describedGroups("performer", { with: ["a", "b"], without: ["c", "d"], match: "all" })
        ).toEqual([
            {
                match: "all",
                rules: [{ t: "described", kind: "performer", ids: ["a", "b"], match: "all" }],
            },
            {
                match: "none",
                rules: [{ t: "described", kind: "performer", ids: ["c", "d"], match: "any" }],
            },
        ]);
    });
});

describe("whether a search could be found on somebody (§5c)", () => {
    const keywords = [{ name: "Redhead", aliases: ["ginger"] }];

    it("matches the start of a word, or an alias, and not the middle of a short one", () => {
        expect(searchReachesKeywords("red", keywords)).toBe(true);
        expect(searchReachesKeywords("beach ging", keywords)).toBe(true);
        expect(searchReachesKeywords("head", keywords)).toBe(true);
        expect(searchReachesKeywords("ead", keywords)).toBe(false);
        expect(searchReachesKeywords("", keywords)).toBe(false);
    });
});
