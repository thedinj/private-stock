import { describe, expect, it } from "vitest";

import { printAspect, printPosition } from "./printFrame";

const wide = { width: 1920, height: 1080 };
const tall = { width: 1080, height: 1920 };

describe("a print's panel", () => {
    it("is given width by its picture's shape, within reason", () => {
        expect(printAspect({ width: 4, height: 3 })).toBeCloseTo(4 / 3);
        expect(printAspect(wide)).toBe(1.5);
        expect(printAspect(tall)).toBe(0.62);
        expect(printAspect({ width: null, height: null })).toBe(1.5);
    });

    it("moves only along the trimmed side, and stops at the picture's edge", () => {
        expect(printPosition(wide, { x: 0.5, y: 0.1 }, 1)).toBe("50.0% 50.0%");
        expect(printPosition(wide, { x: 0.05, y: 0.1 }, 1)).toBe("0.0% 50.0%");
        expect(printPosition(wide, { x: 0.95, y: 0.1 }, 1)).toBe("100.0% 50.0%");
        expect(printPosition(tall, { x: 0.2, y: 0.1 }, 1)).toBe("50.0% 0.0%");
        expect(printPosition({ width: 4, height: 3 }, { x: 0.1, y: 0.9 }, 4 / 3)).toBe(
            "50.0% 50.0%"
        );
    });
});
