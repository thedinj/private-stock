/**
 * The keys of everything that plays, in one table (§14 "Hotkeys"): the item viewer's, and which
 * of them the tasting and the showcase answer too. A key means one thing: a mode answers it the
 * viewer's way or not at all, and a test fails if two modes give one press two meanings.
 *
 * Every player answers them through one listener, `useStageKeys`, which looks the press up here:
 * the page gives it the items, the review and the fields, the player the transport and the clip
 * marks, and the still stage the zoom. The help view is drawn from this list, the tooltips read
 * their keys from it, and a test fails if one press is claimed twice or if a player listens for
 * keys on its own (`playersShare.test.ts`).
 *
 * A press is named the way `keyPress` names an event: the character a printable key produces
 * (so `t` and `T` are two presses, Shift being part of the character), `Digit0`–`Digit9` and
 * `Numpad0`–`Numpad9` by physical key (the number row seeks and the numpad rates, and both give
 * the same `key`), `Space`, and anything else by its `key` with `Shift+` when Shift is held.
 */

/**
 * Where keys are answered: the item viewer, a clip's page (§14e), a reel's (§14d), the tasting
 * (§14g) and the showcase (§14f).
 */
export type StageMode = "viewer" | "clip" | "reel" | "tasting" | "showcase";

const EVERYWHERE: readonly StageMode[] = ["viewer", "clip", "reel", "tasting", "showcase"];
/** Everything with one film on the stage and a transport under it. */
const PLAYING: readonly StageMode[] = ["viewer", "clip", "reel", "tasting"];
/** Everything with something of yours to judge. */
const JUDGING: readonly StageMode[] = ["viewer", "clip", "tasting"];

type ViewerKeyGroup = "transport" | "items" | "clips" | "review" | "fields" | "page";

/**
 * The controls whose tooltips name their key, so a re-key in this table reaches the tooltip,
 * the help and the handler together.
 */
export type ViewerAction =
    | "play"
    | "speed"
    | "mute"
    | "fullscreen"
    | "actualSize"
    | "capture"
    | "contactSheet"
    | "next"
    | "previous"
    | "bookmark"
    | "find"
    | "leap"
    | "leapBack"
    | "markIn"
    | "markOut"
    | "saveClip"
    | "review"
    | "reviewMode"
    | "rate"
    | "favourite"
    | "trash"
    | "screening"
    | "seek"
    | "jump"
    | "frame"
    | "percent"
    | "scroll"
    | "confirm"
    | "anotherMoment"
    | "spotlight"
    | "open"
    | "anyTag"
    | "close"
    | "help";

/** The fields a key jumps into. A facet's are named by the facet, not by the room's word. */
export type ViewerField = "performer" | "source" | "tag" | "note";

interface ViewerKey {
    group: ViewerKeyGroup;
    /** Every press that does it, as `keyPress` names them. */
    presses: readonly string[];
    /** How the help writes the key. */
    shown: string;
    /** What it does. A field's binding leaves this to `fieldTitle`, which knows the room. */
    does: string;
    field?: ViewerField;
    /** Where it is answered; the viewer alone when absent. */
    modes?: readonly StageMode[];
    /** What the help calls it where that differs: the showcase's "next" is a tile. */
    doesIn?: Partial<Record<StageMode, string>>;
    /** The control whose tooltip shows this key, and the keys it shows. */
    action?: ViewerAction;
    /** How a tooltip writes the keys; several are alternatives, not a chord. */
    tip?: readonly string[];
}

export const VIEWER_KEY_GROUPS: readonly { group: ViewerKeyGroup; title: string }[] = [
    { group: "transport", title: "Playing" },
    { group: "items", title: "Through the set" },
    { group: "clips", title: "Marking a clip" },
    { group: "review", title: "Judging it" },
    { group: "fields", title: "Writing about it" },
    { group: "page", title: "Anywhere" },
];

const digits = (prefix: "Digit" | "Numpad", from: number, to: number): string[] =>
    Array.from({ length: to - from + 1 }, (_, index) => `${prefix}${from + index}`);

export const VIEWER_KEYS: readonly ViewerKey[] = [
    // Transport: the player's, and the still stage's space and f.
    {
        group: "transport",
        presses: ["Space", "k"],
        shown: "Space / k",
        does: "Play or pause",
        action: "play",
        modes: EVERYWHERE,
        doesIn: { showcase: "Pause the wall, or let it go on" },
        tip: ["Space", "k"],
    },
    {
        group: "transport",
        presses: ["ArrowLeft", "ArrowRight", "Shift+ArrowLeft", "Shift+ArrowRight"],
        shown: "← →",
        does: "Back or on 5 seconds, or 30 with Shift",
        action: "seek",
        tip: ["←", "→"],
        modes: PLAYING,
        doesIn: {
            viewer: "Back or on 5 seconds, or 30 with Shift. On a photo in full screen: the previous or next, or, zoomed in, move around it",
        },
    },
    {
        group: "transport",
        presses: ["j", "l"],
        shown: "j / l",
        does: "Back or on by the bar's jump lengths",
        action: "jump",
        tip: ["j", "l"],
        modes: PLAYING,
    },
    {
        group: "transport",
        presses: [",", "."],
        shown: ", .",
        does: "A frame back or on, paused",
        action: "frame",
        tip: [",", "."],
        modes: PLAYING,
    },
    {
        group: "transport",
        presses: digits("Digit", 0, 9),
        shown: "0–9",
        does: "Jump to 0–90% of the way through",
        action: "percent",
        tip: ["0–9"],
        modes: PLAYING,
    },
    {
        group: "transport",
        presses: ["-", "_", "+", "="],
        shown: "- +",
        does: "Slower or faster",
        action: "speed",
        modes: PLAYING,
        doesIn: { viewer: "Slower or faster. On a photo in full screen: zoom out or in" },
        tip: ["−", "+"],
    },
    {
        group: "transport",
        presses: ["m"],
        shown: "m",
        does: "Mute",
        action: "mute",
        modes: EVERYWHERE,
        tip: ["m"],
    },
    {
        group: "transport",
        presses: ["f"],
        shown: "f",
        does: "Full screen",
        action: "fullscreen",
        modes: EVERYWHERE,
        tip: ["f"],
    },
    {
        group: "transport",
        presses: ["z"],
        shown: "z",
        does: "On a photo in full screen: actual size, or fitted again",
        action: "actualSize",
        tip: ["z"],
    },
    {
        group: "transport",
        presses: ["s"],
        shown: "s",
        does: "Take a still of this frame",
        action: "capture",
        tip: ["s"],
        modes: ["viewer", "clip"],
    },
    {
        group: "transport",
        presses: ["g"],
        shown: "g",
        does: "Every frame of the film, to jump to one",
        action: "contactSheet",
        tip: ["g"],
        modes: ["viewer", "clip"],
    },

    {
        group: "items",
        presses: ["n"],
        shown: "n",
        does: "Next item",
        action: "next",
        modes: EVERYWHERE,
        doesIn: {
            clip: "Next clip",
            reel: "Next clip",
            showcase: "Spotlight the next tile",
        },
        tip: ["n"],
    },
    {
        group: "items",
        presses: ["p"],
        shown: "p",
        does: "Previous item",
        action: "previous",
        modes: EVERYWHERE,
        doesIn: {
            clip: "Previous clip",
            reel: "Previous clip",
            showcase: "Spotlight the previous tile",
        },
        tip: ["p"],
    },
    {
        group: "items",
        presses: ["b"],
        shown: "b",
        does: "Bookmark your place here, in a saved view or a playlist",
        action: "bookmark",
        tip: ["b"],
    },
    {
        group: "items",
        presses: ["c"],
        shown: "c",
        does: "Leap to the closest frame in another item. Again within a few seconds: a different match for the same frame",
        action: "leap",
        tip: ["c"],
    },
    {
        group: "items",
        presses: ["C"],
        shown: "Shift c",
        does: "Back a leap",
        action: "leapBack",
        tip: ["Shift+C"],
    },
    {
        group: "items",
        presses: ["i"],
        shown: "i",
        does: "Find: everything that matches this frame, beside the picture",
        action: "find",
        tip: ["i"],
    },

    {
        group: "clips",
        presses: ["["],
        shown: "[",
        does: "Mark the in point",
        action: "markIn",
        tip: ["["],
    },
    {
        group: "clips",
        presses: ["]"],
        shown: "]",
        does: "Mark the out point. The clip's Name field takes the keys; Enter goes on to the tags, where Enter adds one and Tab moves to the next box",
        action: "markOut",
        tip: ["]"],
    },
    {
        group: "clips",
        presses: ["Enter"],
        shown: "Enter",
        does: "In the clip's empty tag box: save the clip (into the reel chosen)",
        action: "saveClip",
        tip: ["Enter"],
    },

    {
        group: "review",
        presses: ["d"],
        shown: "d",
        // Nothing outside review mode (§14d): a stray d must not mark anything.
        does: "In review mode: mark it reviewed for the pass, go to the next",
        action: "review",
        tip: ["d"],
    },
    {
        group: "review",
        presses: ["D"],
        shown: "Shift d",
        does: "Review mode on or off, for the pass used last here: each waits for d (in the Game Room, from its last seconds)",
        action: "reviewMode",
        tip: ["Shift+D"],
    },
    {
        group: "review",
        presses: digits("Numpad", 0, 5),
        shown: "Numpad 1–5 · 0",
        does: "Rate it. Numpad 0 clears it",
        action: "rate",
        tip: ["Numpad 1–5", "Numpad 0"],
        modes: JUDGING,
    },
    {
        group: "review",
        presses: ["h"],
        shown: "h",
        does: "Favourite",
        action: "favourite",
        tip: ["h"],
        modes: JUDGING,
    },
    {
        group: "review",
        presses: ["Delete", "Backspace"],
        shown: "Delete",
        does: "Move to trash, then Enter to confirm",
        doesIn: { clip: "Edit the clip, or discard it" },
        action: "trash",
        // The tasting too (§14j): judging a pour from the stage can bin a dud.
        tip: ["Delete"],
        modes: JUDGING,
    },

    {
        group: "review",
        presses: ["y"],
        shown: "y",
        does: "Yes, the performer it asks about",
        action: "confirm",
        tip: ["y"],
        doesIn: { viewer: "In full screen: yes, the performer it asks about" },
        modes: ["viewer", "tasting"],
    },

    // The tasting's and the showcase's own, on keys the viewer leaves alone.
    {
        group: "items",
        presses: ["a"],
        shown: "a",
        does: "Another moment of this film",
        action: "anotherMoment",
        tip: ["a"],
        modes: ["tasting"],
    },
    {
        group: "items",
        presses: ["Enter"],
        shown: "Enter",
        does: "Open the item's page",
        action: "open",
        tip: ["Enter"],
        doesIn: {
            clip: "Open the whole video at this moment",
            showcase: "Open the tile that has the focus (Tab)",
        },
        modes: ["clip", "tasting", "showcase"],
    },
    {
        group: "items",
        presses: ["v"],
        shown: "v",
        does: "Spotlight on or off: one tile at a time plays with sound",
        action: "spotlight",
        tip: ["v"],
        modes: ["showcase"],
    },
    {
        group: "items",
        presses: ["ArrowUp", "ArrowDown", "PageUp", "PageDown"],
        shown: "↑ ↓ PgUp PgDn",
        does: "Move the wall",
        action: "scroll",
        tip: ["↑", "↓"],
        modes: ["showcase"],
    },
    {
        group: "page",
        presses: ["Escape"],
        shown: "Esc",
        does: "Leave full screen; again, close",
        action: "close",
        tip: ["Esc"],
        modes: EVERYWHERE,
        doesIn: {
            viewer: "With nothing else to leave: back to where you came from (full screen first)",
            clip: "Back to the clips (full screen first)",
            reel: "Back to the reels (full screen first)",
        },
    },

    // One letter per field, by what the field is rather than what the room calls it: w for who,
    // o for origin, t for tag, r for remark.
    { group: "fields", presses: ["w"], shown: "w", does: "", field: "performer", modes: JUDGING },
    {
        group: "fields",
        presses: ["o"],
        shown: "o",
        does: "",
        field: "source",
        modes: ["viewer", "tasting"],
    },
    { group: "fields", presses: ["t"], shown: "t", does: "", field: "tag", modes: JUDGING },
    { group: "fields", presses: ["r"], shown: "r", does: "", field: "note" },
    {
        group: "fields",
        // Shown only: the presses are the field keys above, which the page answers this way in
        // full screen, where the boxes under the stage are not drawn.
        presses: [],
        shown: "w o t",
        does: "The box opens over the picture, which pauses. Enter adds the name and closes it",
        modes: ["viewer", "tasting"],
        doesIn: {
            viewer: "In full screen: the box opens over the picture, which pauses. Enter adds the name and closes it",
        },
    },
    {
        group: "fields",
        presses: ["e"],
        shown: "e",
        does: "Any tag, of any kind, in one box: what you type is looked for in all of them",
        action: "anyTag",
        tip: ["e"],
        modes: JUDGING,
    },
    {
        group: "fields",
        presses: [],
        shown: "=",
        does: "In an empty tag box: the last tag entered in one like it. Enter adds it",
        modes: JUDGING,
    },
    {
        group: "fields",
        // Shown only: the press is the page's close (above), which a field and a clip take first.
        presses: [],
        shown: "Esc",
        does: "Leave the field: the keys go back to the player. Again, with a clip marked: drop the clip",
    },

    { group: "page", presses: ["/"], shown: "/", does: "Search" },
    {
        group: "page",
        presses: ["?"],
        shown: "?",
        does: "These keys",
        action: "help",
        tip: ["?"],
        modes: EVERYWHERE,
    },
    {
        group: "page",
        // `s` is the frame capture, so the screening takes the shifted letter (§14h).
        presses: ["S"],
        shown: "Shift s",
        does: "Private screening: the room's videos, freshly shuffled, full screen",
        action: "screening",
        tip: ["Shift+S"],
    },
];

/** A control's keys, for its tooltip: alternatives, written as the tooltip should show them. */
export const actionKeys = (action: ViewerAction): string[] => [
    ...(VIEWER_KEYS.find((binding) => binding.action === action)?.tip ?? []),
];

/** The bindings a mode answers. */
export const stageKeys = (mode: StageMode): readonly ViewerKey[] =>
    VIEWER_KEYS.filter((binding) => (binding.modes ?? ["viewer"]).includes(mode));

/** What a press does in a mode, if that is a control's action. */
export const stageAction = (mode: StageMode, press: string): ViewerAction | null =>
    stageKeys(mode).find((binding) => binding.presses.includes(press))?.action ?? null;

/** The facts about a keystroke that name it. A `KeyboardEvent` has all three. */
interface KeyFacts {
    key: string;
    code: string;
    shiftKey: boolean;
}

/** A keystroke's name in the table: see the module's comment. */
export const keyPress = ({ key, code, shiftKey }: KeyFacts): string => {
    if (/^(Digit|Numpad)\d$/.test(code)) return code;
    if (key === " ") return "Space";
    // By Shift and not by what it produced: Caps Lock turns every letter into its other self.
    if (/^[a-z]$/i.test(key)) return shiftKey ? key.toUpperCase() : key.toLowerCase();
    if (key.length === 1) return key;

    return shiftKey ? `Shift+${key}` : key;
};

/** The field a press jumps into, if it is one of theirs. */
export const fieldForPress = (press: string, mode: StageMode = "viewer"): ViewerField | null =>
    stageKeys(mode).find((binding) => binding.field && binding.presses.includes(press))?.field ??
    null;

/** A field's key as the keys pressed together, for its tooltip: `["Shift", "T"]`. */
export const fieldKey = (field: ViewerField): string[] => {
    const press = VIEWER_KEYS.find((binding) => binding.field === field)?.presses[0] ?? "";

    return /^[A-Z]$/.test(press) ? ["Shift", press] : [press];
};

/** Which field a facet's box is, or null for a facet with no key (one a scraper invented). */
export const facetField = (kind: string): ViewerField | null => {
    if (kind === "tag") return "tag";
    if (kind === "performer") return "performer";
    if (kind === "source") return "source";

    return null;
};

/**
 * A field's name, in the room's words: Players and Games in the Game Room, People or Performers
 * and Sources elsewhere (§21). The labeller is passed in so this stays a pure function.
 */
export const fieldTitle = (field: ViewerField, plural: (kind: string) => string): string => {
    switch (field) {
        case "performer":
            return plural("performer");
        case "source":
            return plural("source");
        case "tag":
            return plural("tag");
        case "note":
            return "Note";
    }
};
