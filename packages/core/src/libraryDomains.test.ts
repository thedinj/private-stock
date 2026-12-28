import { describe, expect, it } from "vitest";

import {
    DEFAULT_DOMAIN,
    domainProfiles,
    domainSkipsStage,
    parseDomain,
    roomToOpen,
    reviewStartMs,
} from "./libraryDomains.js";

describe("domains (§21)", () => {
    it("opens a forgetful browser in a room that is not guarded", () => {
        expect(domainProfiles[DEFAULT_DOMAIN].guarded).toBe(false);
        expect(domainProfiles.cellar.guarded).toBe(true);
    });

    it("gives every guarded room a hidden line in the switcher, and no other room one", () => {
        for (const profile of Object.values(domainProfiles)) {
            expect(profile.entrance !== null).toBe(profile.guarded);
        }
    });

    it("runs every stage in the cellar", () => {
        for (const stage of ["faces", "embed", "pose", "ocr", "phash", "tileprint"]) {
            expect(domainSkipsStage("cellar", stage)).toBe(false);
        }
    });

    it("skips Look and OCR in the parlour, and keeps its faces", () => {
        expect(domainSkipsStage("family", "embed")).toBe(true);
        expect(domainSkipsStage("family", "pose")).toBe(true);
        expect(domainSkipsStage("family", "ocr")).toBe(true);
        expect(domainSkipsStage("family", "faces")).toBe(false);
    });

    it("skips faces, Look, OCR and the look-alike fingerprints in the game room", () => {
        expect(domainSkipsStage("games", "faces")).toBe(true);
        expect(domainSkipsStage("games", "embed")).toBe(true);
        expect(domainSkipsStage("games", "pose")).toBe(true);
        expect(domainSkipsStage("games", "ocr")).toBe(true);
        expect(domainSkipsStage("games", "phash")).toBe(true);
        expect(domainSkipsStage("games", "tileprint")).toBe(true);
        // Identical copies are still found, and the filmstrip the tile prints read is still made.
        expect(domainSkipsStage("games", "filehash")).toBe(false);
        expect(domainSkipsStage("games", "sprite")).toBe(false);
    });

    it("runs a stage for a room it does not know, rather than silently skipping it", () => {
        expect(domainSkipsStage("attic", "faces")).toBe(false);
        expect(domainSkipsStage(undefined, "faces")).toBe(false);
    });

    it("reads only the rooms it knows", () => {
        expect(parseDomain("family")).toBe("family");
        expect(parseDomain("Family")).toBeNull();
        expect(parseDomain(null)).toBeNull();
    });
});

describe("where a room looks first (§21)", () => {
    it("opens a Game Room recording ten seconds before its end, and the Parlour at the start", () => {
        expect(reviewStartMs("games", 30_000)).toBe(20_000);
        expect(reviewStartMs("family", 600_000, 60_000)).toBeNull();
    });

    it("starts at zero for anything shorter than the tail, and waits for a known length", () => {
        expect(reviewStartMs("games", 6_000)).toBe(0);
        expect(reviewStartMs("games", null)).toBeNull();
        expect(reviewStartMs("games", 0)).toBeNull();
        expect(reviewStartMs("cellar", null, 5_000)).toBeNull();
        expect(reviewStartMs("arcade", 30_000)).toBeNull();
    });

    it("opens a Cellar video two seconds before its first face", () => {
        expect(reviewStartMs("cellar", 600_000, 50_000)).toBe(48_000);
    });

    it("opens a Cellar video at the start when a face is there from the first frame", () => {
        expect(reviewStartMs("cellar", 600_000, 0)).toBeNull();
        expect(reviewStartMs("cellar", 600_000, 1_500)).toBeNull();
    });

    it("opens a tenth of the way in without a face, or with one past a quarter", () => {
        expect(reviewStartMs("cellar", 600_000, null)).toBe(60_000);
        expect(reviewStartMs("cellar", 600_000, 150_000)).toBe(148_000);
        expect(reviewStartMs("cellar", 600_000, 150_001)).toBe(60_000);
    });

    it("opens a short Cellar video at the start", () => {
        expect(reviewStartMs("cellar", 29_999, null)).toBeNull();
        expect(reviewStartMs("cellar", 29_999, 10_000)).toBeNull();
    });
});

describe("the room a tab opens in, with rooms turned off (§21)", () => {
    it("stays where it asked to be when that room is on, guarded or not", () => {
        expect(roomToOpen("games", ["family", "games"])).toBe("games");
        expect(roomToOpen("cellar", ["cellar", "games"])).toBe("cellar");
    });

    it("falls back to the default room when it is on", () => {
        expect(roomToOpen("games", ["family", "cellar"])).toBe(DEFAULT_DOMAIN);
        expect(roomToOpen("cellar", ["games", "family"])).toBe(DEFAULT_DOMAIN);
    });

    it("prefers a room that is not guarded when the default is off", () => {
        expect(roomToOpen("family", ["cellar", "games"])).toBe("games");
        expect(roomToOpen("cellar", ["games"])).toBe("games");
    });

    it("lands in a guarded room only when it is the only one on", () => {
        expect(roomToOpen("family", ["cellar"])).toBe("cellar");
        expect(roomToOpen("games", ["cellar"])).toBe("cellar");
    });

    it("opens the default room when nothing is on", () => {
        expect(roomToOpen("cellar", [])).toBe(DEFAULT_DOMAIN);
    });
});
