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
        expect(snapTileStep("99")).toBe(5);
        expect(snapTileStep(2.6)).toBe(3);
    });
});

describe("tileGridVars", () => {
    it("is what the grid and the gallery were before they could be sized, at the default", () => {
        expect(tileGridVars(DEFAULT_TILE_STEP, false)).toEqual({
            "--tile-w": "190px",
            "--tile-cols": "2",
            "--tile-gaps": "12px",
        });
        expect(tileGridVars(DEFAULT_TILE_STEP, true)).toEqual({
            "--tile-w": "320px",
            "--tile-cols": "1",
            "--tile-gaps": "0px",
        });
    });

    it("gives the gallery one column fewer than the grid, never none", () => {
        expect(tileGridVars(0, false)["--tile-cols"]).toBe("3");
        expect(tileGridVars(0, true)["--tile-cols"]).toBe("2");
        expect(tileGridVars(5, true)["--tile-cols"]).toBe("1");
    });

    it("stops the gallery at the width covers are made", () => {
        expect(tileGridVars(5, true)["--tile-w"]).toBe("640px");
    });
});
