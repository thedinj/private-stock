import { describe, expect, it } from "vitest";

import { stillFindings, type KnownText } from "./ocrStill.js";
import { buildTagMatcher } from "./ocrTagMatch.js";

/** What a photograph's single reading is worth (§5d "Photographs"). */

const known: KnownText = {
    matcher: buildTagMatcher([
        { tagId: "jane", name: "Jane Doe" },
        { tagId: "al", name: "Al" },
        { tagId: "site", name: "Example Site" },
    ]),
    strings: new Set(["northlight"]),
};
const floors = { minLength: 4, confidenceMin: 0.5 };

let next = 0;
const word = (text: string, confidence: number, line = "1") => {
    next += 1;

    return {
        atMs: 0,
        text,
        confidence,
        line,
        box: { x: (next % 10) / 10, y: 0.9, w: 0.1, h: 0.05 },
    };
};
const texts = (words: ReturnType<typeof word>[]) =>
    stillFindings(words, known, floors).map((finding) => finding.text);

describe("stillFindings", () => {
    it("keeps a name the library knows however faintly read, as the name alone", () => {
        expect(
            texts([word("©", 0.9), word("JANE", 0.2), word("DOE", 0.3), word("xq", 0.4)])
        ).toEqual(["JANE DOE"]);
        expect(texts([word("janedoe", 0.2)])).toEqual(["janedoe"]);
        expect(texts([word("examplesite.biz", 0.2)])).toEqual(["examplesite.biz"]);
        expect(texts([word("NorthLight", 0.2)])).toEqual(["NorthLight"]);
    });

    it("does not join a name across lines, nor take a misreading for it, nor a short name", () => {
        expect(texts([word("JANE", 0.2, "1"), word("DOE", 0.2, "2")])).toEqual([]);
        expect(texts([word("JANE", 0.2), word("D0E", 0.2)])).toEqual([]);
        expect(texts([word("Al", 0.9)])).toEqual([]);
    });

    it("keeps a web address, and a long word surely read, and leaves texture", () => {
        expect(texts([word("unheard.com", 0.3)])).toEqual(["unheard.com"]);
        expect(texts([word("UNHEARD", 0.7)])).toEqual(["UNHEARD"]);
        expect(texts([word("UNHEARD", 0.69)])).toEqual([]);
        expect(texts([word("SHORT", 0.95)])).toEqual([]);
        expect(texts([word("~—|~~~", 0.95)])).toEqual([]);
    });

    it("says one string once, at its surest", () => {
        const found = stillFindings(
            [word("UNHEARD", 0.8, "1"), word("unheard", 0.9, "2")],
            known,
            floors
        );

        expect(found).toEqual([
            expect.objectContaining({
                text: "unheard",
                confidence: 0.9,
                occurrences: 2,
                stability: 1,
            }),
        ]);
    });
});
