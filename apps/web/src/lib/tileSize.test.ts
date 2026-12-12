import { describe, expect, it } from "vitest";

import { DEFAULT_TILE_STEP, snapTileStep, tileGridVars } from "./tileSize";

describe("snapTileStep", () => {
    it("falls back to the default for nothing stored or anything unreadable", () => {
        expect(snapTileStep(null)).toBe(DEFAULT_TILE_STEP);
        expect(snapTileStep("")).toBe(DEFAULT_TILE_STEP);
        expect(snapTileStep("large")).toBe(DEFAULT_TILE_STEP);
    });

    it("keeps a stored step and snaps anything else onto one", () => {
        expect(snapTileStep("4")).toBe(4);
        expect(snapTileStep("-3")).toBe(0);
        expect(snapTileStep("99")).toBe(7);
        expect(snapTileStep(2.6)).toBe(3);
    });
});

describe("tileGridVars", () => {
    it("is what the grid was before it could be sized, at the default", () => {
        expect(tileGridVars(DEFAULT_TILE_STEP)).toEqual({
            "--tile-w": "190px",
            "--tile-cols": "2",
            "--tile-gaps": "12px",
        });
    });

    it("keeps at least the step's columns, down to one", () => {
        expect(tileGridVars(0)["--tile-cols"]).toBe("3");
        expect(tileGridVars(7)["--tile-cols"]).toBe("1");
    });

    it("stops at the width covers are made", () => {
        expect(tileGridVars(7)["--tile-w"]).toBe("640px");
    });
});
