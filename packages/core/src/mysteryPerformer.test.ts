import { describe, expect, it } from "vitest";

import { isMysteryLabel, mysteryLabel } from "./mysteryPerformer.js";

describe("mystery performers", () => {
    it("labels them in the room's own word", () => {
        expect(mysteryLabel("cellar", 14)).toBe("Mystery Performer 14");
        expect(mysteryLabel("family", 14)).toBe("Mystery Person 14");
        expect(mysteryLabel("games", 14)).toBe("Mystery Player 14");
    });

    it("knows its own labels from names", () => {
        expect(isMysteryLabel("mystery performer 3")).toBe(true);
        expect(isMysteryLabel("Mystery Player 120")).toBe(true);
        expect(isMysteryLabel("Mystery Jane")).toBe(false);
        expect(isMysteryLabel("Rose Tattoo")).toBe(false);
    });
});
