import { z } from "zod";

/**
 * An account's mark (§12c "Your mark"): one or two letters or emoji, or an emblem, in a color. It stands
 * in the header and beside the account's name, and is the same in every room.
 *
 * Keys only. The drawings are `AccountMark.tsx`'s and the colors the theme's; both are typed by
 * these lists, so a key added here will not compile until it has been drawn or mixed.
 */

/** In the order they are offered: the bar, the card table, the evening out, the rest. */
export const markEmblems = [
    "coupe",
    "bottle",
    "corkscrew",
    "grapes",
    "key",
    "candle",
    "spade",
    "club",
    "diamond",
    "die",
    "knight",
    "hat",
    "bowTie",
    "mask",
    "record",
    "umbrella",
    "moon",
    "star",
    "flame",
    "leaf",
    "moth",
    "fish",
    "cat",
    "owl",
] as const;
export const markEmblemSchema = z.enum(markEmblems);
export type MarkEmblem = z.infer<typeof markEmblemSchema>;

/** No red: the dot that says processing is paused is red, and stands on the mark. */
export const markColors = [
    "gold",
    "cream",
    "copper",
    "rose",
    "plum",
    "slate",
    "sky",
    "jade",
    "moss",
] as const;
export const markColorSchema = z.enum(markColors);
export type MarkColor = z.infer<typeof markColorSchema>;

export const MARK_LETTERS_MAX = 2;

/**
 * How long two characters may be as stored, in code points: a family or a flag is one character to
 * whoever chose it and up to ten to the database.
 */
export const MARK_LETTERS_STORED_MAX = 32;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The characters of a string as a reader counts them, so a joined emoji is one. */
export const markCharacters = (value: string): string[] =>
    Array.from(graphemes.segment(value), ({ segment }) => segment);

/** Whether a character is drawn as a picture in its own colors: an emoji, a flag, a keycap. */
export const isEmojiCharacter = (character: string): boolean =>
    /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(character);

export const accountMarkSchema = z
    .object({
        /** Null for the first letter of the display name. Kept while an emblem is showing. */
        letters: z
            .string()
            .trim()
            .min(1)
            .refine((value) => markCharacters(value).length <= MARK_LETTERS_MAX, "Use one or two")
            // Counted as SQLite's length() does, so the column's CHECK agrees.
            .refine(
                (value) => Array.from(value).length <= MARK_LETTERS_STORED_MAX,
                "Use something simpler"
            )
            .nullable(),
        /** Shown instead of the letters when set. */
        emblem: markEmblemSchema.nullable(),
        /** Null for the house color: the accent of whichever room you are in. */
        color: markColorSchema.nullable(),
    })
    .strict();
export type AccountMark = z.infer<typeof accountMarkSchema>;

/** What a letters box keeps of whatever is typed or pasted into it. */
export const clampMarkLetters = (value: string): string =>
    markCharacters(value.trim()).slice(0, MARK_LETTERS_MAX).join("");

/** The letters a mark shows: its own, or the first of the name. */
export const markLetters = (mark: AccountMark, name: string): string =>
    (mark.letters ?? markCharacters(name.trim())[0] ?? "").toUpperCase();

/**
 * A mark from its stored keys. One that has since been retired reads as never chosen, rather than
 * failing the whole account.
 */
export const readAccountMark = (row: {
    markLetters: string | null;
    markEmblem: string | null;
    markColor: string | null;
}): AccountMark => ({
    letters: row.markLetters ?? null,
    emblem: markEmblemSchema.safeParse(row.markEmblem).data ?? null,
    color: markColorSchema.safeParse(row.markColor).data ?? null,
});
