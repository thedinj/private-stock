import { describe, expect, it } from "vitest";

import { TAG_LINK_URL_MAX, tagLinkLabel, tagLinkSchema } from "./tagLink.js";

describe("a tag's link", () => {
    it.each([
        ["https://example.test/jane", "https://example.test/jane"],
        ["  http://example.test ", "http://example.test/"],
        ["example.test", "https://example.test/"],
        ["www.example.test/a,b?c=1", "https://www.example.test/a,b?c=1"],
        ["nas.example.test:8080/x", "https://nas.example.test:8080/x"],
        ["HTTPS://Example.TEST/Jane", "https://example.test/Jane"],
        ["https://example.test/@jane", "https://example.test/@jane"],
    ])("takes %j", (typed, stored) => {
        expect(tagLinkSchema.parse(typed)).toBe(stored);
        // What is stored is sent back with every save, so it has to survive unchanged.
        expect(tagLinkSchema.parse(stored)).toBe(stored);
    });

    it.each([
        "",
        "jane",
        "javascript:alert(1)",
        "java\nscript:alert(1)",
        "data:text/html,x",
        "mailto:jane@example.test",
        "ftp://example.test/",
        "//example.test/",
        "https:///jane",
        "https://me:secret@example.test/",
        "me@example.test",
        "https://exa mple.test/",
        `https://example.test/${"x".repeat(TAG_LINK_URL_MAX)}`,
    ])("refuses %j", (typed) => {
        expect(tagLinkSchema.safeParse(typed).success).toBe(false);
    });

    it("reads without its scheme, www or last slash", () => {
        expect(tagLinkLabel("https://www.example.test/")).toBe("example.test");
        expect(tagLinkLabel("http://example.test/jane?x=1")).toBe("example.test/jane?x=1");
    });
});
