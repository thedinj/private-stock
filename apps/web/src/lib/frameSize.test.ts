import { describe, expect, it } from "vitest";

import { frameColumns, frameWidthAt, snapFrameWidth, USUAL_FRAME_WIDTH } from "./frameSize";

/** The tray beside the picture, less its padding and a scrollbar; a phone's; the page's. */
const TRAY = 472;
const PHONE = 328;
const PAGE = 1000;

describe("frameColumns", () => {
    it("is each sheet's usual size until one is chosen", () => {
        expect(frameColumns(TRAY, 112, USUAL_FRAME_WIDTH).columns).toBe(4);
        expect(frameColumns(PHONE, 100, USUAL_FRAME_WIDTH).columns).toBe(3);
        expect(frameColumns(PAGE, 160, USUAL_FRAME_WIDTH).columns).toBe(6);
    });

    it("offers six to two across the tray, and four to two on a phone", () => {
        expect(frameColumns(TRAY, 112, USUAL_FRAME_WIDTH)).toMatchObject({ fewest: 2, most: 6 });
        expect(frameColumns(PHONE, 100, USUAL_FRAME_WIDTH)).toMatchObject({ fewest: 2, most: 4 });
    });

    it("gives every notch back from the width it saved", () => {
        for (const width of [288, PHONE, TRAY, 488, PAGE, 1600]) {
            const { fewest, most } = frameColumns(width, 112, USUAL_FRAME_WIDTH);

            for (let columns = fewest; columns <= most; columns++) {
                const saved = snapFrameWidth(String(frameWidthAt(width, columns)));

                expect(frameColumns(width, 112, saved).columns).toBe(columns);
            }
        }
    });

    it("has an answer before the grid has a size", () => {
        expect(frameColumns(0, 112, USUAL_FRAME_WIDTH).columns).toBe(1);
    });
});

describe("snapFrameWidth", () => {
    it("reads nothing, or nonsense, as nothing chosen", () => {
        for (const value of [null, "", "large", "-20", "Infinity"]) {
            expect(snapFrameWidth(value)).toBe(USUAL_FRAME_WIDTH);
        }
    });

    it("keeps a width within what is offered", () => {
        expect(snapFrameWidth("150.5")).toBe(150.5);
        expect(snapFrameWidth("5")).toBe(74);
        expect(snapFrameWidth("9000")).toBe(245);
    });
});
