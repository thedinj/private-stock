import { describe, expect, it } from "vitest";

import {
    DEFAULT_WEB_SEARCHES,
    WEB_SEARCHES_MAX,
    WEB_SEARCH_NAME_MAX,
    WEB_SEARCH_URL_MAX,
    webSearchEngineSchema,
    webSearchListSchema,
    webSearchUrl,
    webSearchUrlForTerm,
    type WebSearchEngine,
} from "./webSearch.js";

const engine = (url: string): WebSearchEngine => ({
    name: "Test",
    url,
    kinds: ["performer", "source", "tag"],
    rooms: ["family", "cellar", "games"],
});

const NAME = "https://example.test/?q={name}";
const SLUG = "https://example.test/people/{slug}";
const ANY = "https://example.test/?q={any}";

describe("webSearchUrl", () => {
    it("encodes the name, so it cannot add to the address", () => {
        expect(webSearchUrl(engine(NAME), ["Jane Doe"])).toBe("https://example.test/?q=Jane%20Doe");
        expect(webSearchUrl(engine(NAME), ["A&b=c#d/$&"])).toBe(
            "https://example.test/?q=A%26b%3Dc%23d%2F%24%26"
        );
    });

    it.each([
        ["Jane Doe", "jane-doe"],
        ["  Zoë O'Brien! ", "zoe-obrien"],
        ["山田 太郎", encodeURIComponent("山田-太郎")],
    ])("makes a slug of %s", (name, expected) => {
        expect(webSearchUrl(engine(SLUG), [name])).toBe(`https://example.test/people/${expected}`);
    });

    it("has no address for a name with nothing to make a slug of", () => {
        expect(webSearchUrl(engine(SLUG), ["!!!"])).toBeNull();
    });

    it("quotes the names for {any}, dropping quotes of their own", () => {
        const query = (names: string[]) =>
            new URL(webSearchUrl(engine(ANY), names)!).searchParams.get("q");

        expect(query(["Jane Doe"])).toBe('"Jane Doe"');
        expect(query(["Jane Doe", 'J. "Jay" Doe'])).toBe('"Jane Doe" OR "J. Jay Doe"');
        expect(query(Array.from({ length: 20 }, (_, n) => `n${n}`))?.split(" OR ")).toHaveLength(8);
    });

    it("asks for several names only where the engine can", () => {
        expect(webSearchUrl(engine(NAME), ["a", "b"])).toBeNull();
        expect(webSearchUrl(engine(SLUG), ["a", "b"])).toBeNull();
    });
});

describe("webSearchUrlForTerm", () => {
    it("takes the words as typed, for {any} too", () => {
        expect(webSearchUrlForTerm(engine(NAME), "  red door ")).toBe(
            "https://example.test/?q=red%20door"
        );
        expect(new URL(webSearchUrlForTerm(engine(ANY), 'red "door"')!).searchParams.get("q")).toBe(
            'red "door"'
        );
    });

    it("makes a slug for {slug}", () => {
        expect(webSearchUrlForTerm(engine(SLUG), "Zoë O'Brien")).toBe(
            "https://example.test/people/zoe-obrien"
        );
    });

    it("has no address for nothing typed, or nothing to make a slug of", () => {
        expect(webSearchUrlForTerm(engine(NAME), "   ")).toBeNull();
        expect(webSearchUrlForTerm(engine(SLUG), "!!!")).toBeNull();
    });
});

describe("an engine's URL", () => {
    it.each([NAME, SLUG, ANY, "http://nas.local:8080/{name}"])("takes %s", (url) => {
        expect(webSearchEngineSchema.safeParse(engine(url)).success).toBe(true);
    });

    it.each([
        "javascript:alert('{name}')",
        "java\nscript:alert('{name}')",
        "data:text/html,{name}",
        "//example.test/{name}",
        "https:///{name}",
        "https://{name}.test/",
        "https://{name}/",
        "https://me:secret@example.test/{name}",
        "https://example.test/",
        "https://example.test/{name}/{slug}",
        "https://example.test/{nmae}",
        "https://exa\tmple.test/{name}",
    ])("refuses %j", (url) => {
        expect(webSearchEngineSchema.safeParse(engine(url)).success).toBe(false);
    });
});

describe("the list", () => {
    it("starts with engines that are valid", () => {
        expect(webSearchListSchema.safeParse(DEFAULT_WEB_SEARCHES).success).toBe(true);
    });

    it("fits the Setting column at its longest", () => {
        const longest = {
            ...engine(ANY.padEnd(WEB_SEARCH_URL_MAX, "x")),
            name: "n".repeat(WEB_SEARCH_NAME_MAX),
        };
        const list = Array.from({ length: WEB_SEARCHES_MAX }, () => longest);

        expect(webSearchListSchema.safeParse(list).success).toBe(true);
        expect(JSON.stringify(list).length).toBeLessThanOrEqual(20_000);
    });
});
