import { describe, expect, it } from "vitest";

import { ratingAfterPressing, ratingFromNumpad, ratingWhilePending } from "./userMedia";

/**
 * What clicking a star means, given what is already stored (§6, §14b).
 *
 * The numpad deliberately does not follow it — see the next block.
 */

describe("clicking a star", () => {
    it("sets it when it differs from what is stored", () => {
        expect(ratingAfterPressing(4, null)).toBe(4);
        expect(ratingAfterPressing(4, 2)).toBe(4);
    });

    /** The same one again takes it back: the mouse's route to unrated. */
    it("clears it when it is the one already given", () => {
        expect(ratingAfterPressing(3, 3)).toBeNull();
    });

    it("has nothing to take back when nothing is stored", () => {
        // A first press is always a set, so no number can arrive at null from unrated.
        for (const pressed of [1, 2, 3, 4, 5]) {
            expect(ratingAfterPressing(pressed, null)).toBe(pressed);
        }
    });
});

/**
 * What a numpad digit means (§14b): a confirming press must never clear, because it is made by
 * somebody who cannot see the stars. 0 is the only way the numpad clears.
 */
describe("pressing a numpad digit", () => {
    it("sets 1–5, whatever is stored", () => {
        for (const digit of [1, 2, 3, 4, 5]) expect(ratingFromNumpad(digit)).toBe(digit);
    });

    it("clears with 0", () => {
        expect(ratingFromNumpad(0)).toBeNull();
    });
});

/**
 * What the stars show while a patch is in flight.
 *
 * The bug this exists for: clearing sends `{ rating: null }`, and `variables?.rating ??
 * stored` reads that as "no rating was sent" and falls back to the rating being cleared. The
 * write was always right; the stars simply did not move until the round trip returned, and a
 * control that does the right thing while showing the wrong thing cannot be told apart from
 * one that does nothing. On a NAS that window is long enough to conclude the feature is
 * missing.
 */
describe("what the stars show mid-flight", () => {
    it("shows a rating that has been sent but not yet confirmed", () => {
        expect(ratingWhilePending(null, { rating: 4 })).toBe(4);
        expect(ratingWhilePending(2, { rating: 4 })).toBe(4);
    });

    it("shows a clear that has been sent but not yet confirmed", () => {
        // The case `??` got wrong: null is a value here, not an absence.
        expect(ratingWhilePending(3, { rating: null })).toBeNull();
    });

    it("leaves the rating alone for a patch that says nothing about it", () => {
        // Marking a favourite must not blank the stars on the way past.
        expect(ratingWhilePending(3, { favorite: true })).toBe(3);
    });

    it("shows what is stored when nothing is in flight", () => {
        expect(ratingWhilePending(3, undefined)).toBe(3);
        expect(ratingWhilePending(null, undefined)).toBeNull();
    });

    /**
     * Pressing the same star twice, end to end: the rule that decides what to send, and the
     * rule that decides what to show while it is being sent. They were written apart, and
     * the second one is where clearing broke.
     */
    it("clears and looks cleared, in one gesture", () => {
        const stored = 3;
        const sent = { rating: ratingAfterPressing(3, stored) };

        expect(sent.rating).toBeNull();
        expect(ratingWhilePending(stored, sent)).toBeNull();
    });
});
