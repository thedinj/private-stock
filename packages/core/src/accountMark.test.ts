import { describe, expect, it } from "vitest";

import {
    accountMarkSchema,
    clampMarkLetters,
    isEmojiCharacter,
    markLetters,
    readAccountMark,
} from "./accountMark.js";

const NONE = { letters: null, emblem: null, color: null };

describe("the letters", () => {
    it("are the first of the name until some are chosen", () => {
        expect(markLetters(NONE, " guest room")).toBe("G");
        expect(markLetters({ ...NONE, letters: "gr" }, "Guest")).toBe("GR");
        expect(markLetters(NONE, "")).toBe("");
    });

    it("are cut to two characters as a reader counts them", () => {
        expect(clampMarkLetters(" abc ")).toBe("ab");
        expect(clampMarkLetters("🍷🍸🍹")).toBe("🍷🍸");
        // A family joined from four people, a flag of two halves, a hand with its skin tone.
        expect(clampMarkLetters("👨‍👩‍👧‍👦🇫🇷👍🏽")).toBe("👨‍👩‍👧‍👦🇫🇷");
    });

    it("know an emoji from a letter", () => {
        expect(["🍷", "🇫🇷", "♠", "👍🏽"].every(isEmojiCharacter)).toBe(true);
        expect(["A", "é", "7", "&"].some(isEmojiCharacter)).toBe(false);
    });
});

describe("accountMarkSchema", () => {
    it("takes two characters and refuses three, or none", () => {
        const parses = (letters: string) =>
            accountMarkSchema.safeParse({ ...NONE, letters }).success;

        expect(parses("🍷🍸")).toBe(true);
        expect(parses("👨‍👩‍👧‍👦👨‍👩‍👧‍👦")).toBe(true);
        expect(parses("abc")).toBe(false);
        expect(parses("  ")).toBe(false);
    });

    it("refuses an emblem nobody has drawn", () => {
        expect(accountMarkSchema.safeParse({ ...NONE, emblem: "crown" }).success).toBe(false);
    });
});

describe("readAccountMark", () => {
    it("reads a retired key as never chosen", () => {
        expect(
            readAccountMark({ markLetters: "GR", markEmblem: "gone", markColor: "jade" })
        ).toEqual({ letters: "GR", emblem: null, color: "jade" });
    });
});
