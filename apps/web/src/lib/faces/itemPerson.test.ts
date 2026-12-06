import { describe, expect, it } from "vitest";

import { tastingSuggestion } from "./itemPerson";

const jane = { id: "jane", name: "Jane", pictureUrl: null };
const ann = { id: "ann", name: "Ann", pictureUrl: null };

describe("tastingSuggestion", () => {
    it("asks about the first person who looks like a performer the item does not carry", () => {
        const people = [
            { state: "confirmed" as const, tagged: true, performer: ann },
            { state: "suggested" as const, tagged: true, performer: ann },
            { state: "unknown" as const, tagged: false, performer: null },
            { state: "suggested" as const, tagged: false, performer: jane },
        ];

        expect(tastingSuggestion(people, new Set())?.performer.id).toBe("jane");
    });

    it("asks nothing about a performer already answered here, or with nobody suggested", () => {
        const people = [{ state: "suggested" as const, tagged: false, performer: jane }];

        expect(tastingSuggestion(people, new Set(["jane"]))).toBeNull();
        expect(tastingSuggestion(undefined, new Set())).toBeNull();
    });
});
