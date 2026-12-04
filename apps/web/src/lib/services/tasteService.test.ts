import { describe, expect, it, vi } from "vitest";

vi.mock("./mediaService", () => ({ resolveMediaFile: vi.fn() }));

const { parseTaste } = await import("./tasteService");

/**
 * The `taste=` parameter (§14g, "On a TV"). Narrow on purpose: every accepted value is a file
 * the cache may hold, so only whole-second starts and the tasting's own lengths get through.
 */
describe("parseTaste", () => {
    it("reads a start and a length", () => {
        expect(parseTaste("754000-10000")).toEqual({ startMs: 754_000, lengthMs: 10_000 });
    });

    it("is null when no taste is asked for", () => {
        expect(parseTaste(null)).toBeNull();
    });

    it.each(["754250-10000", "0-7000", "0-10000x", "-1-10000", "90000000-10000", ""])(
        "refuses %s",
        (value) => {
            expect(() => parseTaste(value)).toThrow(/taste/);
        }
    );
});
