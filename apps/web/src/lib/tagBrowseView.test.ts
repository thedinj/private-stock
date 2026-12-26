import { describe, expect, it } from "vitest";

import { parseView } from "./libraryQuery";
import {
    activeTagFilters,
    NO_TAG_FILTERS,
    tagBrowseFields,
    tagGridHref,
    TAG_GRID_LIMIT,
    tagSortsFor,
    togetherHref,
} from "./tagBrowseView";
import { defineView } from "./urlView";

const definition = defineView("/tags/performers", tagBrowseFields);
const read = (query: string) => definition.parse(new URLSearchParams(query));

describe("a Tags page's address", () => {
    it("round-trips every filter, and leaves the defaults out", () => {
        const query =
            "sort=rating&dir=asc&photos=no&unused=1&duplicates=1&size=none%2Cmany&rating=none";
        const href = definition.href(read(query));

        expect(new URLSearchParams(href.split("?")[1])).toEqual(new URLSearchParams(query));
        expect(definition.href({ ...read(query), ...NO_TAG_FILTERS })).toBe(
            "/tags/performers?sort=rating&dir=asc"
        );
    });

    it("drops answers it does not know", () => {
        expect(read("size=huge,few&photos=maybe")).toMatchObject({ size: ["few"], photos: "any" });
    });
});

describe("the chips", () => {
    it("removes one answer and leaves its neighbour", () => {
        const view = read("size=one,many&photos=no");
        const chips = activeTagFilters(view);

        expect(chips.map((chip) => chip.label)).toEqual(["No photos", "1 video", "50+ videos"]);
        expect({ ...view, ...chips[1].clear }.size).toEqual(["many"]);
    });
});

describe("who sees a keyword (§6)", () => {
    it("filters by it, says it, and lets it go", () => {
        const view = read("scope=public");
        const [chip] = activeTagFilters(view);

        expect(view.scope).toBe("public");
        expect(chip.label).toBe("Shared");
        expect({ ...view, ...chip.clear }.scope).toBe(read("").scope);
        expect(definition.href({ ...view, ...NO_TAG_FILTERS })).toBe("/tags/performers");
    });
});

describe("performers by their own keywords (§6)", () => {
    const view = read("keywords=red,ret&notKeywords=todo&keywordsOn=them");

    it("says them by name, and each exclusion goes on its own", () => {
        const names: Record<string, string> = { red: "redhead", ret: "retired", todo: "acquire" };
        const chips = activeTagFilters(view, (id) => names[id]);

        expect(chips.map((chip) => chip.label)).toEqual([
            "Tagged redhead and retired on them",
            "Not tagged acquire on them",
        ]);
        expect({ ...view, ...chips[1].clear }.notKeywords).toEqual([]);
        expect(read("keywords=red").keywordMatch).toBe("all");
    });

    it("opens the library's live filter rather than a list of the tags", () => {
        const href = tagGridHref("performer", view, ["a", "b"]);

        expect(parseView(new URLSearchParams(href.slice(2))).groups).toEqual([
            {
                match: "all",
                rules: [{ t: "described", kind: "performer", ids: ["red", "ret"], match: "all" }],
            },
            {
                match: "none",
                rules: [{ t: "described", kind: "performer", ids: ["todo"], match: "any" }],
            },
        ]);
    });
});

describe("performers by the keywords on their videos (§6)", () => {
    const label = (query: string) =>
        activeTagFilters(read(`keywords=red&${query}`), () => "redhead").map((chip) => chip.label);

    it("looks anywhere unless told, and says where else and how much", () => {
        expect(label("")).toEqual(["Tagged redhead"]);
        expect(label("keywordsOn=videos")).toEqual(["Tagged redhead on their videos"]);
        expect(label("keywordAmount=half")).toEqual([
            "Tagged redhead on them or at least half their videos",
        ]);
        // How much is a question about videos, and there are none to ask about.
        expect(label("keywordsOn=them&keywordAmount=half")).toEqual(["Tagged redhead on them"]);
    });

    it("names the tags for a grid, the library having no such filter", () => {
        const href = tagGridHref("performer", read("keywords=red&keywordsOn=videos"), ["a", "b"]);

        expect(parseView(new URLSearchParams(href.slice(2))).groups[0].rules).toEqual([
            { t: "tag", id: "a" },
            { t: "tag", id: "b" },
        ]);
    });

    it("opens the items both are on, photos too and clips never", () => {
        const kindOf = (videos: boolean, photos: boolean) => {
            const href = togetherHref("a", "b", { videos, photos });
            const view = parseView(new URLSearchParams(href.slice(2)));

            expect(view.tags).toEqual(["a", "b"]);

            return [view.kind, view.groups.length];
        };

        expect(kindOf(true, false)).toEqual(["video", 0]);
        expect(kindOf(false, true)).toEqual(["image", 0]);
        expect(kindOf(true, true)).toEqual(["all", 1]);
    });

    it("orders by a keyword's videos only while there is one keyword", () => {
        const sorts = (kind: string, query: string) => tagSortsFor(kind, read(query));

        expect(sorts("performer", "keywords=red")).toContain("keywordItems");
        expect(sorts("performer", "keywords=red,ret")).not.toContain("keywordItems");
        expect(sorts("performer", "")).not.toContain("reach");
        expect(sorts("tag", "")).toContain("reach");
    });
});

describe("opening the list as a grid", () => {
    const opened = (query: string, ids: string[]) =>
        parseView(new URLSearchParams(tagGridHref("performer", read(query), ids).split("?")[1]));

    it("matches any of the tags, no more than a filter can hold", () => {
        const ids = Array.from({ length: TAG_GRID_LIMIT + 5 }, (_, i) => `tag-${i}`);
        const view = opened("photos=yes", ids);

        expect(view.kind).toBe("video");
        expect(view.groups).toHaveLength(1);
        expect(view.groups[0]).toMatchObject({ match: "any", facet: "performer" });
        expect(view.groups[0].rules).toHaveLength(TAG_GRID_LIMIT);
    });

    it("opens photos when the tags have no videos", () => {
        expect(opened("size=none", ["a", "b"]).kind).toBe("image");
        expect(opened("size=none,one", ["a", "b"]).kind).toBe("video");
    });

    it("uses the live favourites rule when favourites is all that is asked", () => {
        expect(opened("favorite=1", ["a", "b"]).groups[0].rules).toEqual([
            { t: "favTags", kind: "performer" },
        ]);
        expect(opened("favorite=1&photos=yes", ["a", "b"]).groups[0].rules).toHaveLength(2);
    });
});

describe("the Named / Unnamed filter", () => {
    it("is in the address, on a chip that clears it, and off by default", () => {
        const view = read("named=no");

        expect(activeTagFilters(view)).toEqual([
            { id: "named", label: "Unnamed", clear: { named: "any" } },
        ]);
        expect(definition.href({ ...view, ...NO_TAG_FILTERS })).toBe("/tags/performers");
    });
});

describe("the Has links / No links filter", () => {
    it("is in the address, on a chip that clears it, and off by default", () => {
        const view = read("links=no");

        expect(activeTagFilters(view)).toEqual([
            { id: "links", label: "No links", clear: { links: "any" } },
        ]);
        expect(definition.href({ ...view, ...NO_TAG_FILTERS })).toBe("/tags/performers");
    });
});
