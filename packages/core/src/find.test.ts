import { describe, expect, it } from "vitest";

import { findQuerySchema, personFilter } from "./find.js";
import { mediaQuerySchema } from "./schemas/media.js";

describe("personFilter", () => {
    it("asks nothing of anybody, or of an item with nobody tagged", () => {
        expect(personFilter("any", ["p1"])).toEqual({});
        expect(personFilter("same", [])).toEqual({});
        expect(personFilter("other", [])).toEqual({});
    });

    it("wants any one of several performers, not all of them", () => {
        expect(personFilter("same", ["p1"])).toEqual({ tags: ["p1"] });
        expect(personFilter("same", ["p1", "p2"]).groups).toEqual([
            {
                match: "any",
                rules: [
                    { t: "tag", id: "p1" },
                    { t: "tag", id: "p2" },
                ],
            },
        ]);
    });

    it("leaves untagged items out of somebody else", () => {
        const filter = personFilter("other", ["p1"]);

        expect(filter.notTags).toEqual(["p1"]);
        expect(filter.groups).toEqual([
            { match: "none", rules: [{ t: "untagged", kind: "performer" }] },
        ]);
        // What the library's query makes of it is what was meant.
        expect(mediaQuerySchema.parse(filter)).toMatchObject(filter);
    });
});

describe("findQuerySchema", () => {
    it("reads the items to skip, and refuses anything that is not an id", () => {
        expect(findQuerySchema.parse({ skip: "a,b" }).skip).toEqual(["a", "b"]);
        expect(findQuerySchema.parse({}).skip).toEqual([]);
        expect(findQuerySchema.safeParse({ skip: "../a" }).success).toBe(false);
    });
});
