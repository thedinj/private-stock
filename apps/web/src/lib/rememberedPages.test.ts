import { beforeEach, describe, expect, it, vi } from "vitest";

import { parseView } from "./libraryQuery";
import { FIRST_LIBRARY_QUERY, isLoadAddress, rememberPage } from "./rememberedPages";

/**
 * The sidebar returns you to where each list page was left (§14b). What is recorded decides
 * where it goes, so: only pages that opt in, the library but never the room, and the address
 * whole.
 */

const room = vi.hoisted(() => ({ current: "cellar" }));

// The real `roomKey`'s rule, over a room the test can move: the Cellar keeps the bare key.
vi.mock("./activeDomain", () => ({
    roomKey: (key: string) => (room.current === "cellar" ? key : `${key}@${room.current}`),
}));

const store = new Map<string, string>();

beforeEach(() => {
    store.clear();
    room.current = "cellar";
    vi.stubGlobal("localStorage", {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
    });
});

describe("remembering a page", () => {
    it("keeps each room's last search apart, the Cellar's under the old key (§21)", () => {
        rememberPage("/", "view=grid&tags=t1");
        room.current = "family";
        rememberPage("/", "view=grid&tags=t2");
        rememberPage("/review/duplicates", "tab=near");

        expect(store.get("ps:libraryView")).toBe("view=grid&tags=t1");
        expect(store.get("ps:libraryView@family")).toBe("view=grid&tags=t2");
        expect(store.get("ps:section:/review@family")).toBe("/review/duplicates");
        expect(store.has("ps:section:/review")).toBe(false);
    });

    it("does not keep a private screening's shuffle as the last search, but does the next change (§14h)", () => {
        rememberPage("/", "view=grid&tags=t1");
        rememberPage("/", "sort=random&view=grid&seed=5&screening=1");

        expect(store.get("ps:libraryView")).toBe("view=grid&tags=t1");

        rememberPage("/", "sort=random&view=grid&seed=5&page=1");

        expect(store.get("ps:libraryView")).toBe("sort=random&view=grid&seed=5&page=1");
    });

    it("remembers which kind of tag was looked at last, and not one tag's own page", () => {
        rememberPage("/tags/keywords", "unused=1");
        rememberPage("/tags/some-id", "");

        expect(store.get("ps:section:/tags")).toBe("/tags/keywords");
        expect(store.get("ps:page:/tags/keywords")).toBe("unused=1");
    });

    it("records a listed page's whole address", () => {
        rememberPage("/reels", "q=intro&page=2");

        expect(store.get("ps:page:/reels")).toBe("q=intro&page=2");
    });

    it("keeps a moved page's old key, and remembers the review queue last used", () => {
        rememberPage("/review/duplicates", "tab=near&page=2");

        expect(store.get("ps:page:/duplicates")).toBe("tab=near&page=2");
        expect(store.get("ps:section:/review")).toBe("/review/duplicates");
    });

    it("ignores pages that are not listed", () => {
        rememberPage("/admin", "anything=1");
        rememberPage("/media/m1", "at=12");

        expect(store.size).toBe(0);
    });

    it("keeps the library under the key it has always had, and never records the room", () => {
        rememberPage("/", "view=grid&kind=image&page=3");
        rememberPage("/", "");

        expect(store.get("ps:libraryView")).toBe("view=grid&kind=image&page=3");
    });

    it("remembers only a search, so passing through the clean library keeps the last one", () => {
        rememberPage("/", "view=grid&tags=t1");
        rememberPage("/", "view=grid");
        rememberPage("/", "view=grid&page=2");
        rememberPage("/", "root=r1");

        expect(store.get("ps:libraryView")).toBe("view=grid&tags=t1");
    });

    it("knows the address a page load opened on, so another room's search is not taken (§21)", () => {
        const loaded = "https://stock.example/?view=grid&tags=t1";

        expect(isLoadAddress("/", "view=grid&tags=t1", loaded)).toBe(true);
        // Encoded differently by the router, still the same address.
        expect(isLoadAddress("/", "q=a+b", "https://stock.example/?q=a%20b")).toBe(true);
        expect(isLoadAddress("/", "view=grid&tags=t2", loaded)).toBe(false);
        expect(isLoadAddress("/reels", "view=grid&tags=t1", loaded)).toBe(false);
    });

    it("starts the library on videos before anything is remembered", () => {
        expect(parseView(new URLSearchParams(FIRST_LIBRARY_QUERY)).kind).toBe("video");
    });
});
