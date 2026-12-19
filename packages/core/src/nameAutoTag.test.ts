import { describe, expect, it } from "vitest";

import {
    bestNameTier,
    nameAutoTags,
    nameTier,
    pickNameAutoTags,
    screenNameTags,
} from "./nameAutoTag.js";

/** §5d "Tagging from a name, by itself": which names may tag without anybody pressing anything. */

describe("screenNameTags", () => {
    const untrusted = { earned: 0, refused: false, clash: false };
    const earned = { earned: 3, refused: false, clash: false };
    const performer = (kind: string, matchedText: string) => ({
        kind,
        matchedText,
        tagKind: "performer",
    });

    it("takes a full name, alone or inside other text, read right", () => {
        expect(screenNameTags(performer("exact", "KATE LYNX"), untrusted)).toBe(true);
        expect(screenNameTags(performer("contains", "KATE LYNX"), undefined)).toBe(true);
        expect(screenNameTags(performer("near", "KATE LYNX"), earned)).toBe(false);
    });

    it("takes a one-word name without the performer having earned it, unless refused or shared", () => {
        expect(screenNameTags(performer("exact", "SOLAZOLA"), untrusted)).toBe(true);
        expect(screenNameTags(performer("contains", "SOLAZOLA"), untrusted)).toBe(true);
        expect(screenNameTags(performer("exact", "SOLAZOLA"), undefined)).toBe(false);
        expect(
            screenNameTags(performer("exact", "SOLAZOLA"), { ...untrusted, refused: true })
        ).toBe(false);
        expect(screenNameTags(performer("exact", "SOLAZOLA"), { ...untrusted, clash: true })).toBe(
            false
        );
    });

    it("takes a source's name on the same terms, with no facts to weigh", () => {
        const source = (kind: string, matchedText: string) => ({
            kind,
            matchedText,
            tagKind: "source",
        });

        expect(screenNameTags(source("contains", "examplesite"), undefined)).toBe(true);
        expect(screenNameTags(source("exact", "Example Site"), undefined)).toBe(true);
        expect(screenNameTags(source("near", "examplesite"), undefined)).toBe(false);
        expect(screenNameTags(source("exact", "exsi"), undefined)).toBe(false);
    });

    it("takes every reading of a trusted source, misreadings and short names too", () => {
        const trusted = (kind: string, matchedText: string) => ({
            kind,
            matchedText,
            tagKind: "source",
            trusted: true,
        });

        expect(screenNameTags(trusted("near", "OnlyFanis"), undefined)).toBe(true);
        expect(screenNameTags(trusted("near", "ansly"), undefined)).toBe(true);
        expect(screenNameTags(trusted("exact", "exsi"), undefined)).toBe(true);
        expect(screenNameTags(trusted("manual", "examplesite"), undefined)).toBe(false);
        expect(screenNameTags({ ...performer("near", "SOLAZOLA"), trusted: true }, earned)).toBe(
            false
        );
    });

    it("never takes a misreading or a short name, however trusted", () => {
        expect(screenNameTags(performer("near", "SOLAZOLA"), earned)).toBe(false);
        expect(screenNameTags(performer("exact", "CHRIS"), { ...earned, earned: 99 })).toBe(false);
    });
});

describe("nameTier", () => {
    it("reads a name the same whatever separates its words", () => {
        for (const name of ["Parker Lee", "parker_lee", "Parker+Lee", "parker.lee", "ParkerLee"]) {
            expect(nameTier(name)).toBe("strong");
        }
    });

    it("cannot split a name stored glued in lower case, so it has to earn its trust", () => {
        expect(nameTier("parkerlee")).toBe("medium");
    });

    it("keeps short names and short full names out of the strong tier", () => {
        expect(nameTier("Chris")).toBe("weak");
        expect(nameTier("Nate")).toBe("weak");
        expect(nameTier("solazola")).toBe("medium");
        expect(nameTier("Jo Li")).toBe("medium");
        // A one-letter word is an initial, not a name to trust.
        expect(nameTier("J Marguerite")).toBe("medium");
        expect(nameTier("Kate Lynx")).toBe("strong");
    });

    it("takes the strongest of a performer's names", () => {
        expect(bestNameTier(["Chris", "Chris Temple"])).toBe("strong");
        expect(bestNameTier([])).toBe("weak");
    });
});

describe("nameAutoTags", () => {
    const facts = { earned: 0, refused: false, clash: false };

    it("tags a full name, and a one-word name only once it has earned it", () => {
        expect(nameAutoTags({ ...facts, names: ["Kate Lynx"] }).tags).toBe(true);
        expect(nameAutoTags({ ...facts, names: ["solazola"] }).tags).toBe(false);
        expect(nameAutoTags({ ...facts, names: ["solazola"], earned: 3 }).tags).toBe(true);
        expect(nameAutoTags({ ...facts, names: ["solazola"], earned: 3, refused: true }).tags).toBe(
            false
        );
    });

    it("never tags a short name, or one another tag in the room also answers to", () => {
        expect(nameAutoTags({ ...facts, names: ["Chris"], earned: 99 }).tags).toBe(false);
        expect(nameAutoTags({ ...facts, names: ["Rae Riley"], clash: true }).tags).toBe(false);
    });
});

describe("pickNameAutoTags", () => {
    it("keeps the pairs of performers whose names pass, by performer", () => {
        const picked = pickNameAutoTags(
            [
                { mediaId: "m1", tagId: "kate" },
                { mediaId: "m2", tagId: "kate" },
                { mediaId: "m3", tagId: "chris" },
            ],
            [
                {
                    tagId: "kate",
                    name: "Kate Lynx",
                    names: ["Kate Lynx"],
                    earned: 0,
                    refused: false,
                    clash: false,
                },
                {
                    tagId: "chris",
                    name: "Chris",
                    names: ["Chris"],
                    earned: 9,
                    refused: false,
                    clash: false,
                },
            ]
        );

        expect([...picked]).toEqual([["kate", { name: "Kate Lynx", mediaIds: ["m1", "m2"] }]]);
    });
});
