import { describe, expect, it } from "vitest";

import { nukeDefault, nukeMovable, nukeVerdict, type NukeFacts } from "./clearOut.js";
import {
    DEFAULT_CLEAR_OUT_SWITCHES,
    clearOutFilterOf,
    clearOutFilterSchema,
    clearOutPileQuerySchema,
    clearOutSwitchesOf,
} from "./schemas/clearOut.js";

const item = (over: Partial<NukeFacts> = {}): NukeFacts & { id: string } => ({
    id: "m1",
    shared: false,
    alwaysKeep: false,
    hasKeyword: false,
    hasClip: false,
    rating: null,
    favorite: false,
    ...over,
});

const DEFAULT = { everythingSolo: false, favouritesToo: false };
const SOLO = { everythingSolo: true, favouritesToo: false };
const ALL = { everythingSolo: true, favouritesToo: true };
const none = { toGoes: new Set<string>(), toStays: new Set<string>() };

describe("a nuke's default (§10j)", () => {
    it("takes what you never saw, which is the point of it", () => {
        expect(nukeDefault(item(), DEFAULT)).toBe("goes");
    });

    it("takes what you rated 2★ or lower", () => {
        expect(nukeDefault(item({ rating: 2 }), DEFAULT)).toBe("goes");
    });

    it("keeps what you rated 3★ or more unless everything solo is chosen", () => {
        expect(nukeDefault(item({ rating: 3 }), DEFAULT)).toBe("stays");
        expect(nukeDefault(item({ rating: 5 }), SOLO)).toBe("goes");
    });

    it("keeps what you cut clips from, whatever the reach, as the pile does", () => {
        expect(nukeDefault(item({ hasClip: true }), DEFAULT)).toBe("stays");
        expect(nukeDefault(item({ hasClip: true, rating: 1 }), ALL)).toBe("stays");
        expect(nukeMovable(item({ hasClip: true }))).toBe(true);
        expect(
            nukeVerdict(item({ hasClip: true }), ALL, { ...none, toGoes: new Set(["m1"]) })
        ).toBe("goes");
    });

    it("keeps what has a keyword, whatever the reach, as the pile does", () => {
        expect(nukeDefault(item({ hasKeyword: true }), ALL)).toBe("stays");
        expect(nukeMovable(item({ hasKeyword: true }))).toBe(true);
        expect(
            nukeVerdict(item({ hasKeyword: true }), ALL, { ...none, toGoes: new Set(["m1"]) })
        ).toBe("goes");
    });

    it("keeps favourites unless both reaches are chosen", () => {
        expect(nukeDefault(item({ favorite: true }), DEFAULT)).toBe("stays");
        expect(nukeDefault(item({ favorite: true }), SOLO)).toBe("stays");
        expect(nukeDefault(item({ favorite: true, rating: 4 }), ALL)).toBe("goes");
    });

    it("always keeps a shared item, whatever the reach", () => {
        expect(nukeDefault(item({ shared: true }), ALL)).toBe("shared");
    });

    it("always keeps what someone else rated 3★+ or favourited", () => {
        expect(nukeDefault(item({ alwaysKeep: true }), ALL)).toBe("stays");
    });
});

describe("a tile moved by hand", () => {
    it("overrides the default either way", () => {
        expect(
            nukeVerdict(item({ rating: 4 }), DEFAULT, { ...none, toGoes: new Set(["m1"]) })
        ).toBe("goes");
        expect(nukeVerdict(item(), DEFAULT, { ...none, toStays: new Set(["m1"]) })).toBe("stays");
        expect(
            nukeVerdict(item({ favorite: true }), DEFAULT, { ...none, toGoes: new Set(["m1"]) })
        ).toBe("goes");
    });

    it("cannot move what is fixed", () => {
        expect(nukeMovable(item({ shared: true }))).toBe(false);
        expect(nukeMovable(item({ alwaysKeep: true }))).toBe(false);
        expect(
            nukeVerdict(item({ shared: true }), DEFAULT, { ...none, toGoes: new Set(["m1"]) })
        ).toBe("shared");
        expect(
            nukeVerdict(item({ alwaysKeep: true }), DEFAULT, { ...none, toGoes: new Set(["m1"]) })
        ).toBe("stays");
    });
});

describe("the Library's Clearing out filter", () => {
    it("spells each setting of the switches one way, and reads it back", () => {
        const all = [true, false].flatMap((favPerformer) =>
            [true, false].flatMap((clips) =>
                [true, false].map((keywords) => ({ favPerformer, clips, keywords }))
            )
        );
        const spelled = all.map(clearOutFilterOf);

        expect(new Set(spelled).size).toBe(8);
        expect(clearOutFilterOf(DEFAULT_CLEAR_OUT_SWITCHES)).toBe("thin");
        expect(clearOutFilterOf({ favPerformer: false, clips: true, keywords: false })).toBe(
            "thin-favperformers-keywords"
        );

        for (const [index, value] of spelled.entries()) {
            expect(clearOutFilterSchema.safeParse(value).success).toBe(true);
            expect(clearOutSwitchesOf(value)).toEqual(all[index]);
        }
    });

    it("refuses a spelling out of order or unknown", () => {
        expect(clearOutFilterSchema.safeParse("thin-clips-favperformers").success).toBe(false);
        expect(clearOutFilterSchema.safeParse("thin-spares").success).toBe(false);
        expect(clearOutFilterSchema.safeParse("thinWithClips").success).toBe(false);
    });
});

describe("the pile's address", () => {
    it("starts with both switches on", () => {
        expect(clearOutPileQuerySchema.parse({})).toEqual({
            favPerformer: true,
            clips: true,
            keywords: true,
        });
    });

    it("reads a switch turned off", () => {
        expect(clearOutPileQuerySchema.parse({ favPerformer: "0" }).favPerformer).toBe(false);
    });
});
