import { describe, expect, it } from "vitest";

import {
    arrangeTagShelves,
    HALF_SHELVES,
    TAG_SHELF_MIX,
    tagShelfDraw,
    tagShelfQuery,
} from "./tagShelves.js";

describe("tagShelfDraw", () => {
    it("draws the same order for the same tag and day, and another for another tag", () => {
        const one = tagShelfDraw("tag-a", 7, "video", true);

        expect(tagShelfDraw("tag-a", 7, "video", true)).toEqual(one);
        expect(
            [8, 9, 10, 11].map((seed) => tagShelfDraw("tag-a", seed, "video", true).join())
        ).not.toEqual(Array(4).fill(one.join()));
        expect(tagShelfDraw("tag-b", 7, "video", true)).not.toEqual(one);
    });

    it("offers enough to fill a day's mix", () => {
        expect(tagShelfDraw("t", 1, "video", false).length).toBeGreaterThan(TAG_SHELF_MIX);
        expect(tagShelfDraw("t", 1, "image", false).length).toBeGreaterThan(TAG_SHELF_MIX);
    });

    it("offers a companion only where Found with can answer", () => {
        expect(tagShelfDraw("t", 1, "video", true)).toContain("with");
        expect(tagShelfDraw("t", 1, "video", false)).not.toContain("with");
    });

    it("never asks a photo for its length, frame rate or whether it was watched", () => {
        const drawn = tagShelfDraw("t", 1, "image", true);

        expect(drawn).not.toContain("quick");
        expect(drawn).not.toContain("sharpOrSmooth");
        expect(drawn).not.toContain("toRate");
        expect(tagShelfQuery("quick", "image")).toBeNull();
    });
});

describe("arrangeTagShelves", () => {
    it("puts the half-width shelves together, after the whole ones, keeping the draw's order", () => {
        expect(arrangeTagShelves(["quick", "upright", "hearts", "unwatched"])).toEqual([
            "upright",
            "unwatched",
            "quick",
            "hearts",
        ]);
        expect([...HALF_SHELVES].every((id) => tagShelfQuery(id, "video") !== null)).toBe(true);
    });
});
