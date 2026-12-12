import { z } from "zod";

import { tagKinds } from "./domain.js";
import { domainKinds, domainKindSchema } from "./libraryDomains.js";

/**
 * Searching the web for a tag (§6 "Searching the web for a tag").
 *
 * An engine is a URL with one placeholder in it. The server never contacts the site: a link is
 * built here and the browser follows it.
 */

const PLACEHOLDER = /\{(name|slug|any)\}/g;

/** The main name and seven aliases, to keep an address a sane length. */
const ANY_NAMES_MAX = 8;

export const WEB_SEARCHES_MAX = 25;
export const WEB_SEARCH_NAME_MAX = 40;
export const WEB_SEARCH_URL_MAX = 500;

/**
 * What is wrong with an engine's URL, or null. It becomes an `href` on everybody's screen, so only
 * http(s) is let through, and a tag's name may never decide which site is visited.
 */
const urlProblem = (url: string): string | null => {
    // A browser drops tabs and newlines from a URL, so they could hide what is being opened.
    const origin = /\s/.test(url) ? null : /^https?:\/\/([^/?#\\]+)/i.exec(url);

    if (!origin) return "Start with https:// or http://, and leave out spaces";
    if (/[{}@]/.test(origin[1]!)) return "The site's own name cannot hold a placeholder or a login";
    if ((url.match(PLACEHOLDER) ?? []).length !== 1) {
        return "Use exactly one of {name}, {slug} or {any}";
    }

    return URL.canParse(url.replace(PLACEHOLDER, "x")) ? null : "This is not a web address";
};

export const webSearchEngineSchema = z.object({
    name: z.string().trim().min(1, "Give it a name").max(WEB_SEARCH_NAME_MAX),
    url: z
        .string()
        .trim()
        .max(WEB_SEARCH_URL_MAX)
        .superRefine((url, ctx) => {
            const message = urlProblem(url);
            if (message) ctx.addIssue({ code: "custom", message });
        }),
    kinds: z.array(z.enum(tagKinds)).min(1, "Choose at least one"),
    rooms: z.array(domainKindSchema).min(1, "Choose at least one"),
});
export type WebSearchEngine = z.infer<typeof webSearchEngineSchema>;

/** Capped so that the longest list still fits `Setting.value`. */
export const webSearchListSchema = z.array(webSearchEngineSchema).max(WEB_SEARCHES_MAX);

export const webSearchesResponseSchema = z.object({ engines: webSearchListSchema });

/** What a household starts with, until an administrator saves a list of their own. */
export const DEFAULT_WEB_SEARCHES: WebSearchEngine[] = [
    { name: "Google", url: "https://www.google.com/search?q={any}" },
    { name: "Google Images", url: "https://www.google.com/search?udm=2&q={any}" },
].map((engine) => ({ ...engine, kinds: [...tagKinds], rooms: [...domainKinds] }));

/** Whether an engine can look for several names at once. */
export const searchesAnyName = (engine: WebSearchEngine): boolean => engine.url.includes("{any}");

const slug = (name: string): string =>
    name
        .normalize("NFKD")
        // Latin accents only: other scripts' marks are part of the letter.
        .replace(/[̀-ͯ'’]/g, "")
        .normalize("NFC")
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
        .replace(/^-+|-+$/g, "");

const fill = (placeholder: string, names: string[]): string => {
    if (placeholder === "any") {
        return names
            .slice(0, ANY_NAMES_MAX)
            .map((name) => `"${name.replaceAll('"', "")}"`)
            .join(" OR ");
    }

    const [name, ...others] = names;
    if (name === undefined || others.length > 0) return "";

    return placeholder === "slug" ? slug(name) : name;
};

/**
 * The address that searches `engine` for one name, or for any of several. Null where the engine
 * has no way to ask: several names without `{any}`, or a name with nothing to make a slug of.
 */
export const webSearchUrl = (engine: WebSearchEngine, names: string[]): string | null => {
    let empty = false;
    const url = engine.url.replace(PLACEHOLDER, (_, placeholder: string) => {
        const text = fill(placeholder, names);
        if (!text) empty = true;

        return encodeURIComponent(text);
    });

    return empty ? null : url;
};

/**
 * The address that searches `engine` for words somebody typed (§14k "Utilities"), rather than a
 * tag's names. Taken as typed for `{name}` and `{any}` alike: quoting them, as a tag's names are,
 * would make a phrase of words that were not asked for as one, and anybody who wants a phrase can
 * type the quotes. Null when nothing was typed, or nothing is left of it for a slug.
 */
export const webSearchUrlForTerm = (engine: WebSearchEngine, term: string): string | null => {
    const words = term.trim();
    let empty = !words;
    const url = engine.url.replace(PLACEHOLDER, (_, placeholder: string) => {
        const text = placeholder === "slug" ? slug(words) : words;
        if (!text) empty = true;

        return encodeURIComponent(text);
    });

    return empty ? null : url;
};
