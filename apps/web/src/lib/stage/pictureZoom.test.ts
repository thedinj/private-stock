import { describe, expect, it } from "vitest";

import {
    FITTED,
    settle,
    snapToPixels,
    steppedScale,
    tapScale,
    zoomAt,
    zoomFrame,
    zoomLabel,
    zoomRange,
    type ZoomFrame,
} from "./pictureZoom";

const frameOf = (picture: [number, number], dpr = 1): ZoomFrame => {
    const frame = zoomFrame(
        { width: 1000, height: 500 },
        { width: picture[0], height: picture[1] },
        dpr
    );

    if (!frame) throw new Error("no frame");

    return frame;
};

describe("a zoomed picture", () => {
    it("measures 1:1 in the screen's pixels, not CSS's", () => {
        expect(frameOf([4000, 2000]).native).toBeCloseTo(4);
        expect(frameOf([4000, 2000], 2).native).toBeCloseTo(2);
    });

    it("has no frame before anything has a size", () => {
        expect(zoomFrame({ width: 0, height: 5 }, { width: 5, height: 5 }, 1)).toBeNull();
    });

    it("goes below fitted only for a picture smaller than the box", () => {
        expect(zoomRange(frameOf([4000, 2000]))).toEqual({ min: 1, max: 16 });
        expect(zoomRange(frameOf([500, 250]))).toEqual({ min: 0.5, max: 4 });
    });

    it("keeps the point under the pointer still", () => {
        const view = zoomAt(FITTED, 2, { x: 100, y: 50 }, frameOf([4000, 2000]));

        // The picture's own point: (point - offset) / scale, before and after.
        expect((100 - view.x) / view.scale).toBeCloseTo(100);
        expect((50 - view.y) / view.scale).toBeCloseTo(50);
    });

    it("stops at the edges, and centres an axis with room to spare", () => {
        const frame = frameOf([4000, 2000]);

        expect(settle({ scale: 2, x: 9999, y: -9999 }, frame)).toEqual({
            scale: 2,
            x: 500,
            y: -250,
        });
        // Portrait: 250 wide fitted, 500 at 2x, still inside the 1000px box.
        expect(settle({ scale: 2, x: 80, y: 0 }, frameOf([1000, 2000])).x).toBe(0);
        expect(settle({ scale: 1, x: 80, y: 80 }, frame)).toEqual(FITTED);
    });

    it("brings a zoomed picture's ends clear of what is laid over the box, and no fitted one's", () => {
        const frame = { ...frameOf([4000, 2000]), covered: { top: 60, bottom: 100 } };

        expect(settle({ scale: 2, x: 0, y: -9999 }, frame).y).toBe(-350);
        expect(settle({ scale: 2, x: 0, y: 9999 }, frame).y).toBe(310);
        expect(settle({ scale: 1, x: 0, y: -80 }, frame)).toEqual(FITTED);

        // 400 tall at 2x: 50 spare below, so 50 more clears the bar, and the top already is
        // but for 10.
        const short = { ...frameOf([4000, 800]), covered: { top: 60, bottom: 100 } };

        expect(settle({ scale: 2, x: 0, y: -9999 }, short).y).toBe(-50);
        expect(settle({ scale: 2, x: 0, y: 9999 }, short).y).toBe(10);
    });

    it("stops a step at fitted and at 1:1 instead of passing them", () => {
        const frame = frameOf([4000, 2000]);

        expect(steppedScale(3.8, 1.25, frame)).toBeCloseTo(4);
        expect(steppedScale(4, 1.25, frame)).toBeCloseTo(5);
        expect(steppedScale(1.1, 0.8, frame)).toBe(1);
        expect(steppedScale(0.9, 1.25, frameOf([500, 250]))).toBe(1);
    });

    it("double-taps to 1:1, or to twice fitted where 1:1 is hardly a zoom", () => {
        expect(tapScale(frameOf([4000, 2000]))).toBeCloseTo(4);
        expect(tapScale(frameOf([1200, 600]))).toBe(2);
        expect(tapScale(frameOf([500, 250]))).toBe(2);
    });

    it("puts a 1:1 picture's corner on a whole screen pixel", () => {
        const frame = frameOf([4001, 2001], 1.5);
        const view = snapToPixels(
            { scale: frame.native, x: 10.37, y: 4.2 },
            frame,
            { x: 0, y: 0.3 },
            1.5
        );
        const left = (500 + view.x - (frame.fitted.width * view.scale) / 2) * 1.5;

        expect(left).toBeCloseTo(Math.round(left));
        expect(Math.abs(view.x - 10.37)).toBeLessThan(0.5);
    });

    it("says how large it is against 1:1", () => {
        const frame = frameOf([4000, 2000]);

        expect(zoomLabel(FITTED, frame)).toBe("Fit");
        expect(zoomLabel({ scale: 4, x: 0, y: 0 }, frame)).toBe("100%");
        expect(zoomLabel({ scale: 2, x: 0, y: 0 }, frame)).toBe("50%");
    });
});
