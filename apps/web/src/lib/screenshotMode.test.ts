import { describe, expect, it } from "vitest";

import { maskResponse, maskText, writeAllowed } from "./screenshotMode";

describe("maskText", () => {
    it("keeps the shape of a name and none of its words", () => {
        const masked = maskText("Holiday Clip_2026-03.mp4");

        expect(masked).toMatch(/^[A-Z][a-z]{6} [A-Z][a-z]{3}_\d{4}-\d{2}\.mp4$/);
        expect(masked).not.toContain("Holiday");
    });

    it("gives a word the same mask every time, whatever its case", () => {
        expect(maskText("BEACH")).toBe(maskText("beach").toUpperCase());
    });

    it("gives different words different masks", () => {
        const words = Array.from({ length: 300 }, (_, i) =>
            String.fromCharCode(97 + (i % 26), 97 + Math.floor(i / 26), 120, 121)
        );

        expect(new Set(words.map(maskText)).size).toBe(words.length);
    });
});

describe("maskResponse", () => {
    it("masks names at any depth and leaves everything else", () => {
        const body = {
            items: [
                {
                    id: "a-b",
                    kind: "video",
                    title: "Sunset",
                    coverUrl: "/api/art/a/cover",
                    performers: ["Jane Roe"],
                    tags: [{ id: "t", name: "Beach" }],
                },
            ],
            attributes: [{ key: "comment", value: "Secret" }],
        };
        const masked = maskResponse("/api/media?page=1", body);

        expect(JSON.stringify(masked)).not.toMatch(/Sunset|Jane|Roe|Beach|Secret/);
        expect(masked.items[0]).toMatchObject({
            id: "a-b",
            kind: "video",
            coverUrl: "/api/art/a/cover",
        });
        expect(masked.attributes[0].key).toBe("comment");
    });

    it("leaves a media token's address alone", () => {
        const body = { path: "/api/media/x/stream?t=y" };

        expect(maskResponse("/api/media/x/token", body)).toEqual(body);
    });

    it("leaves the settings' own names alone", () => {
        const body = { stages: [{ name: "ocr" }] };

        expect(maskResponse("/api/admin/settings", body)).toEqual(body);
    });
});

describe("writeAllowed", () => {
    it.each([
        ["/api/media", "GET"],
        ["/api/media/x/token", "POST"],
        ["/api/auth/pin/verify", "POST"],
    ])("allows %s %s", (path, method) => expect(writeAllowed(path, method)).toBe(true));

    it.each([
        ["/api/tags/x", "PATCH"],
        ["/api/media/x/tags", "PUT"],
        ["/api/media/x/trash", "DELETE"],
        ["/api/something/new", "POST"],
    ])("refuses %s %s", (path, method) => expect(writeAllowed(path, method)).toBe(false));
});
