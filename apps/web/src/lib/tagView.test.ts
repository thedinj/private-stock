import { describe, expect, it } from "vitest";

import { parseTagView } from "./tagView";

describe("a stored Tags view", () => {
    it("reads the two walls it used to have as Pictures, and a retired one as no choice", () => {
        expect(parseTagView("hang")).toBe("pictures");
        expect(parseTagView("tiles")).toBe("pictures");
        expect(parseTagView("table")).toBe("table");
        expect(parseTagView("map")).toBeNull();
        expect(parseTagView(null)).toBeNull();
    });
});
