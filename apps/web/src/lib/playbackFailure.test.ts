import { describe, expect, it } from "vitest";

import { playbackFailure } from "./playbackFailure";

describe("playbackFailure", () => {
    it("blames the file for a decode error, which only follows a file that opened", () => {
        expect(playbackFailure(3)).toBe("damaged");
    });

    it("blames the connection for a network error", () => {
        expect(playbackFailure(2)).toBe("interrupted");
    });

    it("blames the browser for a source it would not open, or gave no reason for", () => {
        expect(playbackFailure(4)).toBe("refused");
        expect(playbackFailure(undefined)).toBe("refused");
    });
});
