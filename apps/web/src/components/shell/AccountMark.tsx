import {
    isEmojiCharacter,
    MARK_LETTERS_MAX,
    markCharacters,
    markLetters,
    type AccountMark as Mark,
    type MarkEmblem,
} from "@private-stock/core";

import { MARK_COLORS } from "@/theme";

import classes from "./AccountMark.module.scss";

/**
 * An account's mark (§12c "Your mark"): its letters or its emblem on a faint disc of its color.
 *
 * Always beside or inside something that says whose it is, so it is hidden from a screen reader.
 */

/** A silhouette on a 24-unit square. */
interface EmblemDrawing {
    /** Filled. */
    body: string;
    /** Cut back out of the body, as wide as `cutWidth`: an eye, a label's edge. */
    cut?: string;
    cutWidth?: number;
    /** Too thin to fill: a stem, a string. */
    line?: string;
}

const circle = (x: number, y: number, r: number): string =>
    `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

const GRAPES: [number, number][] = [
    [7.6, 10],
    [12, 10],
    [16.4, 10],
    [9.8, 14],
    [14.2, 14],
    [12, 18],
];

const EMBLEMS: Record<MarkEmblem, EmblemDrawing> = {
    coupe: { body: "M4 5h16c0 5-3.5 8-8 8S4 10 4 5z", line: "M12 13v7M8 20.5h8" },
    bottle: {
        body: "M10 2.8h4V8c0 1.5 2.5 2.5 2.5 5v7a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7c0-2.5 2.5-3.5 2.5-5z",
        cut: "M7.5 13.5h9M7.5 17.5h9",
    },
    corkscrew: {
        body: "M5 3h14a2 2 0 0 1 0 4H5a2 2 0 0 1 0-4z",
        line: "M12 7v2.5c4 0 4 2.7 0 2.7s-4 2.7 0 2.7 4 2.7 0 2.7-2 2 0 3.4",
    },
    grapes: {
        body: GRAPES.map(([x, y]) => circle(x, y, 2)).join(""),
        line: "M12 7.5v-4M12 5.5c1.5-2 3.5-2.3 5-1.8",
    },
    key: {
        body: circle(12, 7, 4.2),
        cut: "M12 7h.01",
        cutWidth: 2.8,
        line: "M12 11.2V21M12 16.8h3.6M12 20.6h3",
    },
    candle: {
        body: "M12 2.5c2 2.2 2.6 3.2 2.6 4.4a2.6 2.6 0 0 1-5.2 0c0-1.2.6-2.2 2.6-4.4zM9 12h6v8.5H9z",
        line: "M5.5 20.8h13",
    },
    spade: {
        body: "M12 3c3 4 8 6 8 10.2a4 4 0 0 1-7 2.6c0 2 .8 3.7 2 5.2H9c1.2-1.5 2-3.2 2-5.2a4 4 0 0 1-7-2.6C4 9 9 7 12 3z",
    },
    club: {
        body: "M8.6 10.1a4 4 0 1 1 6.8 0a4 4 0 1 1-2.4 6c.2 1.8.9 3.5 2 4.9H9c1.1-1.4 1.8-3.1 2-4.9a4 4 0 1 1-2.4-6z",
    },
    diamond: { body: "M12 2.5 19 12l-7 9.5L5 12z" },
    die: {
        body: "M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z",
        cut: "M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01",
        cutWidth: 2.8,
    },
    knight: {
        body: "M8 20.5h10c.6-5 .2-9.5-2-12.5-1.4-2-3.4-3.2-5.4-3.5L10 2.8 8.6 5C6.6 6.6 5.6 9 4.5 12.2c-.3 1 .9 2.3 2.2 1.9l3.6-1.4c.6 2.2-2 4-2.3 7.8z",
        cut: "M10 8.4h.01",
        cutWidth: 2.2,
    },
    hat: {
        body: "M7 4h10l-.8 12.5H7.8z",
        cut: "M7.6 12.8h8.8",
        line: "M3 16.8c5 2.7 13 2.7 18 0",
    },
    bowTie: {
        body: "M3 6.5 10 10v4l-7 3.5zM21 6.5 14 10v4l7 3.5zM10 9.3h4v5.4h-4z",
        cut: "M10 10v4M14 10v4",
        cutWidth: 1.2,
    },
    mask: {
        body: "M2.5 8c4-2 6.5-1 9.5.5C15 7 17.5 6 21.5 8c.3 5-2 9-5.5 9-2 0-3-1.5-4-3-1 1.5-2 3-4 3-3.5 0-5.8-4-5.5-9z",
        cut: "M6.2 11.8c1-1 2.3-1 3.3 0M14.5 11.8c1-1 2.3-1 3.3 0",
        cutWidth: 2.2,
    },
    record: {
        body: circle(12, 12, 9),
        cut: "M12 12h.01M12 6.3a5.7 5.7 0 0 1 5.7 5.7M12 17.7A5.7 5.7 0 0 1 6.3 12",
        cutWidth: 1.8,
    },
    umbrella: {
        body: "M3 12.5a9 9 0 0 1 18 0z",
        line: "M12 3.5V2.2M12 12.5v6.3a2.2 2.2 0 0 1-4.4 0",
    },
    moon: { body: "M19.5 14.5A8.5 8.5 0 1 1 9.5 4.5a7 7 0 0 0 10 10z" },
    star: {
        body: "m12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3 1.2-6.2L3 9.5l6.3-.8z",
    },
    flame: {
        body: "M12 2.5c.5 3.5 6 6 6 11.5a6 6 0 0 1-12 0c0-2.5 1.2-4 2.5-5.3.3 1.6 1 2.3 1.8 2.6C10 8 10.5 5 12 2.5z",
    },
    leaf: {
        body: "M5 19C3 10 9 4 20 4c0 11-6 17-15 15z",
        cut: "M6 18l8-8",
        line: "M3.5 20.5 5 19",
    },
    moth: {
        body: "M12 8C9 4.5 5 4 2.5 5c.2 4 2.5 7 6 7.5-2 1-2.8 3-2.3 5.5C9 18 11 16.5 12 14c1 2.5 3 4 5.8 4 .5-2.5-.3-4.5-2.3-5.5 3.5-.5 5.8-3.5 6-7.5C19 4 15 4.5 12 8z",
        line: "M12 8l-2-4M12 8l2-4",
    },
    fish: {
        body: "M3 12c3-5 9-6.5 14-1.5L21 7v10l-4-3.5C12 18.5 6 17 3 12z",
        cut: "M7.8 11.3h.01",
        cutWidth: 2.4,
    },
    cat: {
        body: "M4.5 3.5 9 6.6a9 9 0 0 1 6 0l4.5-3.1v9.7a7.5 7.5 0 0 1-15 0z",
        cut: "M9 12.5h.01M15 12.5h.01",
        cutWidth: 2.6,
    },
    owl: {
        body: "M5 3.5C7 5 9 5.5 12 5.5s5-.5 7-2V13a7 7.5 0 0 1-14 0z",
        cut: "M9 10.3h.01M15 10.3h.01M12 13v1",
        cutWidth: 3,
    },
};

/** On a 30-unit disc. An emoji fills more of it than a letter, or it is too small to make out. */
const LETTER_SIZE = { alone: 16.5, paired: 13.5 };
const EMOJI_SIZE = { alone: 18.5, paired: 10 };

/**
 * An emoji that can also be drawn as a plain character, ♠ or ☕, is asked for as a picture, or it
 * would come out as a letter would.
 */
const asPicture = (character: string): string =>
    Array.from(character).length === 1 && !/\p{Regional_Indicator}/u.test(character)
        ? `${character}\uFE0F`
        : character;

const Letters: React.FC<{ letters: string }> = ({ letters }) => {
    const characters = markCharacters(letters).slice(0, MARK_LETTERS_MAX);
    const fit = characters.length > 1 ? "paired" : "alone";
    // Set by the tallest thing there, so a letter beside an emoji shares its middle.
    const size = characters.some(isEmojiCharacter) ? EMOJI_SIZE[fit] : LETTER_SIZE[fit];

    return (
        <text x="15" y={15 + size * 0.35} textAnchor="middle" fontSize={size} fill="currentColor">
            {characters.map((character, index) =>
                isEmojiCharacter(character) ? (
                    <tspan key={index} className={classes.emoji}>
                        {asPicture(character)}
                    </tspan>
                ) : (
                    <tspan key={index}>{character}</tspan>
                )
            )}
        </text>
    );
};

const Emblem: React.FC<{ emblem: MarkEmblem }> = ({ emblem }) => {
    const { body, cut, cutWidth = 1.6, line } = EMBLEMS[emblem];

    return (
        <g
            transform="translate(5.64 5.64) scale(0.78)"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            <path d={body} fill="currentColor" strokeWidth="1" />
            {line && <path d={line} />}
            {cut && <path d={cut} className={classes.cut} strokeWidth={cutWidth} />}
        </g>
    );
};

interface AccountMarkProps {
    /** Whose it is: the first letter stands in until they choose. */
    name: string;
    mark?: Mark;
    size?: number;
}

const UNCHOSEN: Mark = { letters: null, emblem: null, color: null };

export const AccountMark: React.FC<AccountMarkProps> = ({ name, mark = UNCHOSEN, size = 30 }) => (
    <svg
        className={classes.mark}
        width={size}
        height={size}
        viewBox="0 0 30 30"
        aria-hidden
        focusable="false"
        // No color of its own is the house color, which the stylesheet gives it.
        style={mark.color ? { color: MARK_COLORS[mark.color] } : undefined}
    >
        <circle cx="15" cy="15" r="15" className={classes.disc} />
        {mark.emblem ? (
            <Emblem emblem={mark.emblem} />
        ) : (
            <Letters letters={markLetters(mark, name)} />
        )}
    </svg>
);
