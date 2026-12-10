import { describe, expect, it } from "vitest";

import { withFreshness } from "./freshness";

describe("withFreshness (§14j)", () => {
    const set = new URLSearchParams("kind=video&sort=title&direction=asc&tags=a");

    it("leaves the set alone for any", () => {
        expect(withFreshness(set, "any").toString()).toBe(set.toString());
    });

    it("deals an unseen-first shuffle with a seed and no direction", () => {
        const dealt = withFreshness(set, "first");

        expect(dealt.get("sort")).toBe("fresh");
        expect(Number(dealt.get("seed"))).toBeGreaterThanOrEqual(0);
        expect(dealt.has("direction")).toBe(false);
        expect(dealt.get("tags")).toBe("a");
    });

    it("keeps to the never opened in the page's own order", () => {
        const only = withFreshness(set, "only");

        expect(only.get("watched")).toBe("never");
        expect(only.get("sort")).toBe("title");
    });

    it("never touches a playlist, which keeps its own order", () => {
        const playlist = new URLSearchParams("playlist=p1&order=stored");

        expect(withFreshness(playlist, "first").toString()).toBe(playlist.toString());
        expect(withFreshness(playlist, "only").toString()).toBe(playlist.toString());
    });
});
