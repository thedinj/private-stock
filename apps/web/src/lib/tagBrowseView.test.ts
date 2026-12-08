import { describe, expect, it } from "vitest";

import { parseView } from "./libraryQuery";
import {
    activeTagFilters,
    NO_TAG_FILTERS,
    tagBrowseFields,
    tagGridHref,
    TAG_GRID_LIMIT,
} from "./tagBrowseView";
import { defineView } from "./urlView";

const definition = defineView("/tags/performers", tagBrowseFields);
const read = (query: string) => definition.parse(new URLSearchParams(query));

describe("a Tags page's address", () => {
    it("round-trips every filter, and leaves the defaults out", () => {
        const query = "sort=rating&dir=asc&videos=yes&photos=no&size=one%2Cmany&rating=none";
        const href = definition.href(read(query));

        expect(new URLSearchParams(href.split("?")[1])).toEqual(new URLSearchParams(query));
        expect(definition.href({ ...read(query), ...NO_TAG_FILTERS })).toBe(
            "/tags/performers?sort=rating&dir=asc"
        );
    });

    it("drops answers it does not know", () => {
        expect(read("size=huge,few&videos=maybe")).toMatchObject({ size: ["few"], videos: "any" });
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

describe("opening the list as a grid", () => {
    const opened = (query: string, ids: string[]) =>
        parseView(new URLSearchParams(tagGridHref("performer", read(query), ids).split("?")[1]));

    it("matches any of the tags, no more than a filter can hold", () => {
        const ids = Array.from({ length: TAG_GRID_LIMIT + 5 }, (_, i) => `tag-${i}`);
        const view = opened("videos=yes", ids);

        expect(view.kind).toBe("video");
        expect(view.groups).toHaveLength(1);
        expect(view.groups[0]).toMatchObject({ match: "any", facet: "performer" });
        expect(view.groups[0].rules).toHaveLength(TAG_GRID_LIMIT);
    });

    it("opens photos when the tags have no videos", () => {
        expect(opened("videos=no", ["a", "b"]).kind).toBe("image");
    });

    it("uses the live favourites rule when favourites is all that is asked", () => {
        expect(opened("favorite=1", ["a", "b"]).groups[0].rules).toEqual([
            { t: "favTags", kind: "performer" },
        ]);
        expect(opened("favorite=1&photos=yes", ["a", "b"]).groups[0].rules).toHaveLength(2);
    });
});
