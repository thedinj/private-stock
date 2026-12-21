import { describe, expect, it } from "vitest";

import { pickGreeting } from "./greetings";

/** A local time on a known weekday: 2026-12-18 is a Friday. */
const at = (day: number, hour: number) => new Date(2026, 11, 13 + day, hour, 30);

/** Every line a room can say at a moment, by sweeping the roll. */
const all = (domain: "family" | "cellar", now: Date) =>
    new Set(Array.from({ length: 400 }, (_, i) => pickGreeting(domain, now, () => i / 400)));

describe("the wall's greeting", () => {
    it("says only what fits the moment", () => {
        const lines = all("cellar", at(2, 1));

        expect(lines).toContain("Up late. Reading, presumably.");
        expect(lines).toContain("Oh. It's you.");
        expect(lines).not.toContain("On your lunch break. Respect.");
        expect(lines).not.toContain("Friday night. Big plans, clearly.");
    });

    it("keeps to its room", () => {
        expect(all("family", at(5, 20))).toContain("Friday night. Film night.");
        expect(all("family", at(5, 20))).not.toContain("Friday night. Big plans, clearly.");
        expect(all("cellar", at(5, 20))).toContain("Friday night. Big plans, clearly.");
    });

    it("favours a line for the moment over one for any time", () => {
        const rolls = Array.from({ length: 1000 }, (_, i) =>
            pickGreeting("family", at(5, 20), () => i / 1000)
        );
        const count = (text: string) => rolls.filter((line) => line === text).length;

        expect(count("Friday night. Film night.")).toBeGreaterThan(
            count("Evening. Lights down, volume up.")
        );
        expect(count("Evening. Lights down, volume up.")).toBeGreaterThan(count("Kettle's on."));
    });
});
