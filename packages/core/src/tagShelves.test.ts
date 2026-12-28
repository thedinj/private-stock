import { describe, expect, it } from "vitest";

import {
    arrangeTagShelves,
    HALF_SHELVES,
    TAG_SHELF_MIX,
    tagShelfClaims,
    tagShelfDraw,
    tagShelfQuery,
} from "./tagShelves.js";

describe("tagShelfDraw", () => {
    it("draws the same order for the same tag and day, and another for another tag", () => {
        const one = tagShelfDraw("tag-a", 7, "video");

        expect(tagShelfDraw("tag-a", 7, "video")).toEqual(one);
        expect(
            [8, 9, 10, 11].map((seed) => tagShelfDraw("tag-a", seed, "video").join())
        ).not.toEqual(Array(4).fill(one.join()));
        expect(tagShelfDraw("tag-b", 7, "video")).not.toEqual(one);
    });

    it("offers enough to fill a day's mix", () => {
        expect(tagShelfDraw("t", 1, "video").length).toBeGreaterThan(TAG_SHELF_MIX);
        expect(tagShelfDraw("t", 1, "image").length).toBeGreaterThan(TAG_SHELF_MIX);
    });

    it("offers a companion on every tag, private ones too", () => {
        expect(tagShelfDraw("t", 1, "video")).toContain("with");
    });

    it("never asks a photo for its length, frame rate or whether it was watched", () => {
        const drawn = tagShelfDraw("t", 1, "image");

        expect(drawn).not.toContain("quick");
        expect(drawn).not.toContain("sharpOrSmooth");
        expect(drawn).not.toContain("toRate");
        expect(tagShelfQuery("quick", "image")).toBeNull();
    });
});

describe("tagShelfClaims", () => {
    it("lets the shelves that repeat claim first, then the rest as the page shows them", () => {
        expect(tagShelfClaims(["quick", "hearts", "upright"])).toEqual([
            "hearts",
            "upright",
            "quick",
        ]);
        expect(tagShelfClaims(["hearts", "unwatched", "topRated"])).toEqual([
            "topRated",
            "hearts",
            "unwatched",
        ]);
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
