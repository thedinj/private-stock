import { normalizeText, type ReconciledText, type TextObservation } from "./ocr.js";
import { matchTagNames, type TagMatcher } from "./ocrTagMatch.js";
import { squashName } from "./searchVariants.js";

/**
 * What a photograph says, as pure logic (§5d "Photographs").
 *
 * A video's text is kept once a second frame has seen it. A photograph is one frame, so nothing in
 * it ever was: 3 of 4,864 had any text. What stands in for the second frame is either the library
 * already knowing the words, or their being too long and too surely read to be texture.
 */

/** Sparse text: a watermark is alone in a corner, not in a block (§5d "Photographs"). */
export const OCR_STILL_PAGE_MODE = 11;

/** How surely, and how many letters and digits, a word nobody knows must be read. */
export const OCR_STILL_CONFIDENCE_MIN = 0.7;
export const OCR_STILL_WORD_MIN = 6;

/** A known word shorter than this turns up in texture by accident. */
export const OCR_KNOWN_MIN = 6;

/** Items a string must have been read on before one sighting of it is believed. */
export const OCR_KNOWN_ITEMS = 5;

/** The most words of a line taken together as one name. */
const MAX_WINDOW = 4;

const WEB_ADDRESS = /[a-z0-9-]{4,}\.(com|net|org|tv|xxx|co)\b/i;

/** What the library already knows, to hold a single sighting up against. */
export interface KnownText {
    /** The performers' and sources' names. */
    matcher: TagMatcher;
    /** Strings read on enough items already, squashed. */
    strings: ReadonlySet<string>;
}

const isKnown = (text: string, single: boolean, known: KnownText): boolean => {
    const squashed = squashName(text);

    if (known.strings.has(squashed) || known.strings.has(squashed.replace(/^www/, ""))) {
        return squashed.length >= OCR_KNOWN_MIN;
    }

    // Read right: a misreading of a name is not corroboration of it. Several words must be the
    // name and no more, so that what is stored is the name; one word may have it glued inside.
    return matchTagNames(text, known.matcher, { near: false }).some(
        (match) =>
            squashName(match.matchedText).length >= OCR_KNOWN_MIN &&
            (single || match.kind === "exact")
    );
};

const found = (words: readonly TextObservation[]): ReconciledText => {
    const text = words
        .map((word) => word.text)
        .join(" ")
        .slice(0, 500);
    const x = Math.min(...words.map((word) => word.box.x));
    const y = Math.min(...words.map((word) => word.box.y));

    return {
        text,
        textNorm: normalizeText(text),
        firstAtMs: words[0].atMs,
        lastAtMs: words[0].atMs,
        confidence: words.reduce((sum, word) => sum + word.confidence, 0) / words.length,
        occurrences: 1,
        stability: 1,
        box: {
            x,
            y,
            w: Math.max(...words.map((word) => word.box.x + word.box.w)) - x,
            h: Math.max(...words.map((word) => word.box.y + word.box.h)) - y,
        },
    };
};

/**
 * What of a photograph's words is worth storing: known names and strings, web addresses, and long
 * words surely read. Word by word, as a video's are, so that a rule accepted for one string (§5d
 * "An accepted pair is a rule") holds for the same string in a photograph; words of a line are
 * joined only where together they are something known.
 */
export const stillFindings = (
    observations: readonly TextObservation[],
    known: KnownText,
    floors: { minLength: number; confidenceMin: number }
): ReconciledText[] => {
    const lines = new Map<string, TextObservation[]>();

    observations.forEach((word, index) => {
        if (squashName(word.text) === "") return;

        const key = word.line ?? `alone-${index}`;

        lines.set(key, [...(lines.get(key) ?? []), word]);
    });

    const kept = new Map<string, ReconciledText>();

    const keep = (finding: ReconciledText): void => {
        if (finding.text.length < floors.minLength) return;

        const held = kept.get(finding.textNorm);
        const best = held && held.confidence >= finding.confidence ? held : finding;

        kept.set(finding.textNorm, { ...best, occurrences: (held?.occurrences ?? 0) + 1 });
    };

    for (const words of lines.values()) {
        const used = new Set<number>();

        for (let size = Math.min(MAX_WINDOW, words.length); size >= 1; size -= 1) {
            for (let at = 0; at + size <= words.length; at += 1) {
                const span = Array.from({ length: size }, (_, i) => at + i);

                if (span.some((i) => used.has(i))) continue;

                const window = span.map((i) => words[i]);
                const text = window.map((word) => word.text).join(" ");

                if (isKnown(text, size === 1, known)) {
                    span.forEach((i) => used.add(i));
                    keep(found(window));
                }
            }
        }

        words.forEach((word, i) => {
            if (
                !used.has(i) &&
                (WEB_ADDRESS.test(word.text) ||
                    (word.confidence >= Math.max(OCR_STILL_CONFIDENCE_MIN, floors.confidenceMin) &&
                        squashName(word.text).length >= OCR_STILL_WORD_MIN))
            ) {
                keep(found([word]));
            }
        });
    }

    return [...kept.values()].sort((a, b) => b.confidence - a.confidence);
};
