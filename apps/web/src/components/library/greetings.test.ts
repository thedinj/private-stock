import { describe, expect, it } from "vitest";

import { pickGreeting } from "./greetings";

/** A local time on a known weekday: 2026-12-18 is a Friday. */
const at = (day: number, hour: number) => new Date(2026, 11, 13 + day, hour, 30);

/** Every line a room can say at a moment, by sweeping the roll. */
const all = (
    domain: "family" | "cellar",
    now: Date,
    device: Parameters<typeof pickGreeting>[2] = null
) =>
    new Set(
        Array.from({ length: 1000 }, (_, i) => pickGreeting(domain, now, device, () => i / 1000))
    );

describe("the wall's greeting", () => {
    it("says only what fits the moment", () => {
        const lines = all("cellar", at(2, 1));

        expect(lines).toContain("Up late. Reading, presumably.");
        expect(lines).toContain("Oh. It's you.");
        expect(lines).not.toContain("Most people have a sandwich.");
        expect(lines).not.toContain("Friday night. Big plans, clearly.");
    });

    it("keeps to its room", () => {
        expect(all("family", at(5, 20))).toContain("Friday night. Film night.");
        expect(all("family", at(5, 20))).not.toContain("Friday night. Big plans, clearly.");
        expect(all("cellar", at(5, 20))).toContain("Friday night. Big plans, clearly.");
    });

    it("knows the occasion, including one that moves", () => {
        const christmas = "Christmas Day. The family's upstairs, one assumes.";
        const thanksgiving = "Thanksgiving. We shan't ask for what.";

        expect(all("cellar", new Date(2026, 11, 25, 20))).toContain(christmas);
        expect(all("cellar", new Date(2026, 11, 26, 20))).not.toContain(christmas);
        // The fourth Thursday, not the third, nor the Wednesday before it.
        expect(all("cellar", new Date(2026, 10, 26, 20))).toContain(thanksgiving);
        expect(all("cellar", new Date(2026, 10, 19, 20))).not.toContain(thanksgiving);
        expect(all("cellar", new Date(2026, 10, 25, 20))).not.toContain(thanksgiving);
    });

    it("knows the exact moment", () => {
        const nearlyFive = "Five minutes to five. So close.";

        expect(all("cellar", new Date(2026, 11, 18, 16, 55))).toContain(nearlyFive);
        expect(all("cellar", new Date(2026, 11, 18, 17, 0))).not.toContain(nearlyFive);
        // A Saturday.
        expect(all("cellar", new Date(2026, 11, 19, 16, 55))).not.toContain(nearlyFive);
    });

    it("remarks on the screen it is on", () => {
        const phone = "On the small screen. Discreet, or in a hurry.";
        const big = "On the big monitor. No shame at all, then.";

        expect(all("cellar", at(2, 15), "phone")).toContain(phone);
        expect(all("cellar", at(2, 15), "phone")).not.toContain(big);
        expect(all("cellar", at(2, 15), "bigScreen")).toContain(big);
        expect(all("cellar", at(2, 15))).not.toContain(phone);
    });

    it("favours a line for the moment over one for any time", () => {
        const rolls = Array.from({ length: 1000 }, (_, i) =>
            pickGreeting("family", at(5, 20), null, () => i / 1000)
        );
        const count = (text: string) => rolls.filter((line) => line === text).length;

        expect(count("Friday night. Film night.")).toBeGreaterThan(
            count("Evening. Lights down, volume up.")
        );
        expect(count("Evening. Lights down, volume up.")).toBeGreaterThan(count("Kettle's on."));
    });
});
