import { describe, expect, it } from "vitest";

import { findSamePersonPairs, samePersonKey, type SamePersonInput } from "./samePerson.js";

/** One person, two tags (§5f): what each detector finds, and what keeps partners out. */

const unit = (...values: number[]): Float32Array => {
    const length = Math.hypot(...values);

    return Float32Array.from(values.map((value) => value / length));
};

const performers = (...ids: string[]) =>
    ids.map((tagId) => ({ tagId, domain: "cellar", names: [] as string[] }));

/** Each item's tags, and its people by who they are taken to be. */
const library = (
    items: Record<string, { tags: string[]; people: (string | null)[] }>
): Pick<SamePersonInput, "tagged" | "people"> => ({
    tagged: Object.entries(items).flatMap(([mediaId, { tags }]) =>
        tags.map((tagId) => ({ mediaId, tagId }))
    ),
    people: Object.entries(items).flatMap(([mediaId, { people }]) =>
        people.map((claim) => ({ mediaId, claim }))
    ),
});

describe("two references alike", () => {
    it("pairs two references each nearest the other, the smaller first", () => {
        const found = findSamePersonPairs({
            performers: performers("ann", "bea", "cat"),
            anchors: [
                { tagId: "ann", centre: unit(1, 0.4, 0) },
                { tagId: "bea", centre: unit(1, 0.5, 0) },
                { tagId: "cat", centre: unit(0, 0, 1) },
            ],
            ...library({ x: { tags: ["bea"], people: [] }, y: { tags: ["bea"], people: [] } }),
        });

        expect(found).toEqual([
            expect.objectContaining({ tagId: "ann", otherTagId: "bea", kind: "faces" }),
        ]);
        expect(found[0].similarity).toBeGreaterThan(0.99);
    });

    it("leaves lookalikes under the line, and references of two rooms", () => {
        expect(
            findSamePersonPairs({
                performers: performers("ann", "bea"),
                anchors: [
                    { tagId: "ann", centre: unit(1, 0) },
                    { tagId: "bea", centre: unit(1, 1.6) },
                ],
                tagged: [],
                people: [],
            })
        ).toEqual([]);

        expect(
            findSamePersonPairs({
                performers: [
                    { tagId: "ann", domain: "cellar", names: [] },
                    { tagId: "bea", domain: "family", names: [] },
                ],
                anchors: [
                    { tagId: "ann", centre: unit(1, 0) },
                    { tagId: "bea", centre: unit(1, 0) },
                ],
                tagged: [],
                people: [],
            })
        ).toEqual([]);
    });
});

describe("no face of their own", () => {
    it("finds a tag whose items show only other tags' faces, one of them on most", () => {
        // Katie is tagged from file names that name Natty too; every face is Natty or a co-star.
        const found = findSamePersonPairs({
            performers: performers("katie", "natty", "bailey", "babe"),
            anchors: [],
            ...library({
                a: { tags: ["katie", "natty", "babe"], people: ["natty", "babe"] },
                b: { tags: ["katie", "natty", "bailey"], people: ["natty", "bailey"] },
                c: { tags: ["katie", "natty"], people: [null] },
                d: { tags: ["katie"], people: [] },
            }),
        });

        expect(found).toEqual([
            expect.objectContaining({
                tagId: "katie",
                otherTagId: "natty",
                kind: "noOwnFace",
                items: 2,
                outOf: 3,
            }),
        ]);
    });

    it("says nothing of a tag with a face of their own on any item", () => {
        const found = findSamePersonPairs({
            performers: performers("katie", "natty"),
            anchors: [],
            ...library({
                a: { tags: ["katie", "natty"], people: ["natty"] },
                b: { tags: ["katie", "natty"], people: ["natty"] },
                c: { tags: ["katie"], people: ["katie"] },
            }),
        });

        // Their shared items, one person each, are still asked about -- but not as "no face".
        expect(found.map((pair) => pair.kind)).toEqual(["onePerson"]);
    });
});

describe("one person on screen", () => {
    it("pairs two tags sharing items that each show one person", () => {
        const found = findSamePersonPairs({
            performers: performers("nat", "nasty"),
            anchors: [],
            ...library({
                a: { tags: ["nat", "nasty"], people: [null] },
                b: { tags: ["nat", "nasty"], people: [null] },
                c: { tags: ["nasty"], people: [null] },
            }),
        });

        expect(found).toEqual([
            expect.objectContaining({
                tagId: "nat",
                otherTagId: "nasty",
                kind: "onePerson",
                items: 2,
            }),
        ]);
    });

    it("drops a pair whose references are far apart", () => {
        expect(
            findSamePersonPairs({
                performers: performers("nat", "nasty"),
                anchors: [
                    { tagId: "nat", centre: unit(1, 0) },
                    { tagId: "nasty", centre: unit(0, 1) },
                ],
                ...library({
                    a: { tags: ["nat", "nasty"], people: [null] },
                    b: { tags: ["nat", "nasty"], people: [null] },
                }),
            })
        ).toEqual([]);
    });
});

describe("partners", () => {
    it("are two people once one item shows each of them", () => {
        expect(
            findSamePersonPairs({
                performers: performers("ann", "bea"),
                anchors: [
                    { tagId: "ann", centre: unit(1, 0.4) },
                    { tagId: "bea", centre: unit(1, 0.45) },
                ],
                ...library({
                    a: { tags: ["ann", "bea"], people: ["ann", "bea"] },
                    b: { tags: ["ann", "bea"], people: [null] },
                    c: { tags: ["ann", "bea"], people: [null] },
                }),
            })
        ).toEqual([]);
    });
});

describe("samePersonKey", () => {
    it("is the same whichever way round", () => {
        expect(samePersonKey("b", "a")).toBe(samePersonKey("a", "b"));
    });
});

describe("names alike", () => {
    const named = (names: Record<string, string[]>, domain = "cellar") =>
        Object.entries(names).map(([tagId, each]) => ({ tagId, domain, names: each }));
    const nothing = { anchors: [], tagged: [], people: [] };

    it("pairs a handle with its name, the smaller first, and by an alias", () => {
        expect(
            findSamePersonPairs({
                ...nothing,
                performers: named({ lucy: ["Lucy Moon"], zhandle: ["Somebody", "thelucymoonxx"] }),
                tagged: [{ mediaId: "x", tagId: "lucy" }],
            })
        ).toEqual([
            {
                tagId: "zhandle",
                otherTagId: "lucy",
                domain: "cellar",
                kind: "names",
                similarity: null,
                items: null,
                outOf: null,
            },
        ]);
    });

    it("asks nothing across rooms, or of those with no name", () => {
        expect(
            findSamePersonPairs({
                ...nothing,
                performers: [
                    ...named({ a: ["Lucy Moon"] }),
                    ...named({ b: ["Lucy Moon"] }, "family"),
                    ...named({ c: [], d: [] }),
                ],
            })
        ).toEqual([]);
    });

    it("lets faces far apart, and two people on one item, overrule the names", () => {
        const both = named({ a: ["Lucy Moon"], b: ["lucymoonxx"] });

        expect(
            findSamePersonPairs({
                ...nothing,
                performers: both,
                anchors: [
                    { tagId: "a", centre: unit(1, 0) },
                    { tagId: "b", centre: unit(0, 1) },
                ],
            })
        ).toEqual([]);
        expect(
            findSamePersonPairs({
                anchors: [],
                performers: both,
                ...library({ x: { tags: ["a", "b"], people: ["a", "b"] } }),
            })
        ).toEqual([]);
    });

    it("puts those whose faces are alike too before the rest", () => {
        const found = findSamePersonPairs({
            ...nothing,
            performers: named({
                a: ["Lucy Moon"],
                b: ["lucymoonxx"],
                c: ["Anna Winters"],
                d: ["annawintersvip"],
            }),
            anchors: [
                { tagId: "c", centre: unit(1, 0) },
                { tagId: "d", centre: unit(1, 1.6) },
            ],
        });

        expect(found.map((pair) => pair.tagId)).toEqual(["c", "a"]);
    });
});
