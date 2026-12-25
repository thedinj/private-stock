import { describe, expect, it } from "vitest";

import { applyTagsSchema, createTagSchema } from "./tags.js";
import { bulkTagApplySchema } from "./bulkTags.js";
import { SELECTION_TAG_LIMIT, bulkActionSchema } from "./bulkActions.js";

/**
 * What a write says about a tag: its facet and its name, and never who will see it (§6 "One
 * keyword box"). The server resolves the name, and publishing is a request of its own.
 */

describe("applying tags to an item", () => {
    /** A page open since before the change still sends one; it must not publish anything. */
    it("ignores a scope", () => {
        const parsed = applyTagsSchema.parse({ kind: "tag", scope: "public", names: ["to cut"] });

        expect(parsed).not.toHaveProperty("scope");
        expect(parsed.mode).toBe("replace");
    });

    it("takes tag ids for a removal and for nothing else", () => {
        const removal = { kind: "tag", tagIds: ["t1"] };

        expect(applyTagsSchema.parse({ ...removal, mode: "remove" })).toMatchObject({
            names: [],
            tagIds: ["t1"],
        });
        expect(applyTagsSchema.safeParse({ ...removal, mode: "add" }).success).toBe(false);
        // Above all not here, where no names would mean "clear the facet".
        expect(applyTagsSchema.safeParse(removal).success).toBe(false);
    });
});

describe("coining a tag", () => {
    it("ignores a scope", () => {
        expect(
            createTagSchema.parse({ kind: "tag", scope: "public", name: "x" })
        ).not.toHaveProperty("scope");
    });
});

describe("bulk applying from a filter", () => {
    it("keeps the query's defaults", () => {
        const result = bulkTagApplySchema.safeParse({
            query: { sort: "addedAt", limit: 60 },
            kind: "tag",
            names: ["to cut"],
            expectedCount: 4,
        });

        expect(result.success).toBe(true);
        expect(result.data?.excludeIds).toEqual([]);
    });
});

describe("bulk acting on a selection", () => {
    it("leaves the other actions alone", () => {
        expect(
            bulkActionSchema.safeParse({ action: "rate", mediaIds: ["m1"], rating: 4 }).success
        ).toBe(true);
        expect(bulkActionSchema.safeParse({ action: "trash", mediaIds: ["m1"] }).success).toBe(
            true
        );
    });

    it("takes an untag by id alone", () => {
        expect(
            bulkActionSchema.safeParse({ action: "untag", mediaIds: ["m1"], tagIds: ["t1"] })
                .success
        ).toBe(true);
    });

    it("refuses an untag that names no tag, and one that names too many", () => {
        expect(
            bulkActionSchema.safeParse({ action: "untag", mediaIds: ["m1"], tagIds: [] }).success
        ).toBe(false);
        expect(
            bulkActionSchema.safeParse({
                action: "untag",
                mediaIds: ["m1"],
                tagIds: Array.from({ length: SELECTION_TAG_LIMIT + 1 }, (_, i) => `t${i}`),
            }).success
        ).toBe(false);
    });
});
