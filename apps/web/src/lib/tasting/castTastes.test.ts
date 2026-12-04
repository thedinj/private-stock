import { describe, expect, it } from "vitest";

import type { MediaListItem } from "@private-stock/core";

import { nextFilms, tasteCut } from "./castTastes";
import type { Pages } from "./sequence";

const item = (id: string, over: Partial<MediaListItem> = {}): MediaListItem => ({
    id,
    kind: "video",
    title: id,
    durationMs: 60_000,
    width: null,
    height: null,
    addedAt: "2026-09-28T00:00:00.000Z",
    capturedAt: null,
    sizeBytes: null,
    coverUrl: null,
    previewUrl: null,
    rating: null,
    favorite: false,
    watched: false,
    tags: [],
    tagCount: 0,
    performers: [],
    performerCount: 0,
    probed: true,
    directPlay: true,
    ...over,
});

const photo = (id: string) => item(id, { kind: "image" });

const pagesOf = (...pages: { items: MediaListItem[]; hasMore: boolean }[]): Pages =>
    new Map(pages.map((page, index) => [index, page]));

const none = new Set<string>();
const ids = (result: ReturnType<typeof nextFilms>) => result.films.map((film) => film.item.id);

describe("nextFilms", () => {
    it("takes the films after the item, passing the photographs by", () => {
        const pages = pagesOf({
            items: [item("a"), photo("b"), item("c"), photo("d"), item("e")],
            hasMore: false,
        });

        expect(ids(nextFilms(pages, { page: 0, index: 0 }, none, new Set(["a"]), 10))).toEqual([
            "c",
            "e",
        ]);
    });

    it("stops after a lap, so a small set is queued once", () => {
        const pages = pagesOf({ items: [item("a"), item("b"), item("c")], hasMore: false });

        // From b: c, round to a, and b itself -- then the lap is done.
        expect(ids(nextFilms(pages, { page: 0, index: 1 }, none, none, 10))).toEqual([
            "c",
            "a",
            "b",
        ]);
    });

    it("leaves out what is already queued, and stops at the count", () => {
        const pages = pagesOf({
            items: [item("a"), item("b"), item("c"), item("d"), item("e")],
            hasMore: false,
        });

        expect(ids(nextFilms(pages, { page: 0, index: 0 }, none, new Set(["a", "c"]), 2))).toEqual([
            "b",
            "d",
        ]);
    });

    it("names a page it has not got", () => {
        const pages = pagesOf({ items: [item("a"), item("b")], hasMore: true });
        const result = nextFilms(pages, { page: 0, index: 0 }, none, none, 10);

        expect(ids(result)).toEqual(["b"]);
        expect(result.need).toBe(1);
    });
});

describe("tasteCut", () => {
    it("starts on the whole second, for the clip length", () => {
        expect(tasteCut({ startMs: 754_987, endMs: 764_987 }, 10_000)).toEqual({
            startMs: 754_000,
            lengthMs: 10_000,
        });
    });
});
