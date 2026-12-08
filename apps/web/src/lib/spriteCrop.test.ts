import { describe, expect, it } from "vitest";

import { centreCrop, centreSquare, fillsBox, spriteCropStyle } from "./spriteCrop";

/** Cropping a look's matching frame out of a sprite sheet without stretching it (§5e). */
describe("sprite crops", () => {
    const sheet = { sheetWidth: 2000, sheetHeight: 3560 };

    it("takes the centre square of an upright frame", () => {
        expect(centreSquare({ x: 200, y: 356, width: 200, height: 356, ...sheet })).toEqual({
            x: 200,
            y: 434,
            width: 200,
            height: 200,
            ...sheet,
        });
    });

    it("takes the centre square of a wide frame", () => {
        expect(centreSquare({ x: 0, y: 0, width: 200, height: 112, ...sheet })).toMatchObject({
            x: 44,
            y: 0,
            width: 112,
            height: 112,
        });
    });

    it("scales a square evenly, so a square box shows it unstretched", () => {
        const style = spriteCropStyle(
            "s.jpg",
            centreSquare({ x: 200, y: 356, width: 200, height: 356, ...sheet })
        );

        // The sheet over the square's side on both axes: 2000/200 and 3560/200.
        expect(style.backgroundSize).toBe("1000% 1780%");
    });

    it("takes a centre 16:9 band of an upright frame, for a clip card", () => {
        // 200x356 upright: full width, 112.5 high, centred in the 356.
        expect(centreCrop({ x: 200, y: 356, width: 200, height: 356, ...sheet }, 16 / 9)).toEqual({
            x: 200,
            y: 477.75,
            width: 200,
            height: 112.5,
            ...sheet,
        });
    });

    it("leaves a frame already 16:9 as it is", () => {
        const wide = { x: 0, y: 0, width: 160, height: 90, ...sheet };

        expect(centreCrop(wide, 16 / 9)).toEqual(wide);
    });
});

/** Which skimmed frames fill a gallery tile and which are shown whole (§14b). */
describe("fillsBox", () => {
    it("fills with frames near 16:9, trimming a little", () => {
        for (const aspect of [4 / 3, 16 / 10, 16 / 9, 1.85, 2.39]) {
            expect(fillsBox(aspect, 16 / 9)).toBe(true);
        }
    });

    it("shows upright, square and very wide frames whole", () => {
        for (const aspect of [9 / 16, 3 / 4, 1, 5 / 4, 2.76]) {
            expect(fillsBox(aspect, 16 / 9)).toBe(false);
        }
    });
});
