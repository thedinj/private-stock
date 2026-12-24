/**
 * Screenshot mode: the app with its pictures blurred and its names masked, so a screen can be
 * shared without sharing the library (§15 "Screenshot mode").
 *
 * Two halves, each at one place. Pictures are a rule in `globals.scss`, keyed on
 * `data-screenshot` on the root. Names are masked here, in answers on their way in through
 * `lib/api/client.ts`, so a field is masked wherever it is drawn -- tooltips and labels too.
 *
 * **While it is on, nothing is saved.** Forms hold the masked names, and one sent back would
 * replace the real one. `writeAllowed` is a list of exceptions, so a new route is refused
 * until somebody says otherwise.
 */

const STORAGE_KEY = "ps:screenshotMode";

let enabled: boolean | null = null;

/** Read once per page load: switching reloads, so every answer on a page was treated alike. */
export const isScreenshotMode = (): boolean => {
    if (enabled === null) {
        if (typeof window === "undefined") return false;

        try {
            enabled = localStorage.getItem(STORAGE_KEY) === "1";
        } catch {
            enabled = false;
        }
    }

    return enabled;
};

/** Switches and reloads, which is what empties the caches of answers from before. */
export const setScreenshotMode = (value: boolean): void => {
    try {
        if (value) localStorage.setItem(STORAGE_KEY, "1");
        else localStorage.removeItem(STORAGE_KEY);
    } catch {
        // Storage refused: the reload would come back unswitched, so do not pretend.
        return;
    }

    window.location.reload();
};

/**
 * Fields holding the library's own words. Left out on purpose: `textNorm` and `nameNorm`, which
 * are sent back to ask for more and never drawn, and the names of accounts.
 */
const MASKED_KEYS = new Set([
    "aliases",
    "correctedText",
    "description",
    "detail",
    "error",
    "expected",
    "fileName",
    "files",
    "folders",
    "found",
    "junk",
    "label",
    "lastError",
    "likeTitle",
    "matchedAlias",
    "matchedText",
    "mediaTitle",
    "misses",
    "name",
    "names",
    "networkPath",
    "note",
    "originalText",
    "path",
    "performers",
    "reels",
    "relPath",
    "rootLabel",
    "samplePath",
    "skippedFrom",
    "summary",
    "tagName",
    "taggedWith",
    "text",
    "title",
    "unexpected",
]);

/** Answers whose `name` is the app's own word, which the page looks things up by. */
const UNMASKED_PATHS = [/^\/api\/auth\//, /^\/api\/rooms\b/, /^\/api\/admin\/settings\b/];

const EXTENSION = /\.(mp4|m4v|mkv|avi|mov|wmv|webm|mpe?g|ts|m2ts|flv|jpe?g|png|gif|webp|heic)$/i;
const WORD = /\p{N}+|[\p{L}\p{M}]+/gu;

const LETTERS = "abcdefghijklmnopqrstuvwxyz";
const DIGITS = "0123456789";

/** Word to mask, for this page load. Random, so a mask cannot be worked back to its word. */
const masks = new Map<string, string>();
const used = new Set<string>();

const maskFor = (word: string): string => {
    const known = masks.get(word);

    if (known !== undefined) return known;

    const alphabet = /^\p{N}/u.test(word) ? DIGITS : LETTERS;
    let mask = "";

    // Distinct words get distinct masks while there are any left: names are list keys, and
    // Mantine refuses a list of options with two the same.
    for (let attempt = 0; attempt < 50; attempt += 1) {
        mask = Array.from(word, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join(
            ""
        );

        if (!used.has(mask)) break;
    }

    masks.set(word, mask);
    used.add(mask);

    return mask;
};

/** The same text in other letters: length, case, punctuation and file extension kept. */
export const maskText = (text: string): string => {
    const extension = EXTENSION.exec(text)?.[0] ?? "";
    const stem = text.slice(0, text.length - extension.length);

    return (
        stem.replace(WORD, (word) => {
            const letters = Array.from(word);

            return Array.from(maskFor(word.toLowerCase()).slice(0, letters.length))
                .map((letter, index) =>
                    /\p{Lu}/u.test(letters[index]) ? letter.toUpperCase() : letter
                )
                .join("");
        }) + extension
    );
};

/** A URL of ours, under a key that elsewhere holds a file's path. */
const isAppUrl = (value: string): boolean => value.startsWith("/api/");

const maskValue = (value: unknown, masked: boolean): unknown => {
    if (typeof value === "string") {
        return masked && !isAppUrl(value) ? maskText(value) : value;
    }

    // A list under a masked key is a list of names, unless it is a list of objects, whose
    // own keys decide.
    if (Array.isArray(value)) return value.map((entry) => maskValue(entry, masked));

    if (value !== null && typeof value === "object") {
        // What a file says about itself comes as `{ key, value }` (§5b).
        const attribute = "key" in value && "value" in value;

        return Object.fromEntries(
            Object.entries(value).map(([key, entry]) => [
                key,
                maskValue(entry, MASKED_KEYS.has(key) || (attribute && key === "value")),
            ])
        );
    }

    return value;
};

/** An API answer with the library's words masked. */
export const maskResponse = <T>(path: string, body: T): T =>
    UNMASKED_PATHS.some((pattern) => pattern.test(path)) ? body : (maskValue(body, false) as T);

/** Writes that carry no names and that looking around depends on. */
const ALLOWED_WRITES = [
    /^\/api\/activity$/,
    /^\/api\/auth\/pin\/verify$/,
    /^\/api\/media\/tokens$/,
    /^\/api\/media\/[^/]+\/token$/,
    /^\/api\/media\/[^/]+\/progress$/,
    // Reads, sent as POST for the length of what they ask about.
    /^\/api\/media\/bulk\/tags$/,
    /^\/api\/clips\/bulk\/carried$/,
];

export const writeAllowed = (path: string, method: string): boolean =>
    /^(GET|HEAD)$/i.test(method) ||
    ALLOWED_WRITES.some((pattern) => pattern.test(path.split("?")[0]));
