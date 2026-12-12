import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The desktop helper's key (§5d "A second reading on the desktop").
 *
 * One key for two routes, answered only from the local network. What is worth testing is that
 * nothing else opens them: no key, the wrong key, a key without its prefix, and the right key from
 * outside the house.
 */

let stored: string | null = null;
let trustedProxyHops = 1;

vi.mock("@private-stock/core/server", () => ({
    loadConfig: () => ({ trustedProxyHops }),
}));

vi.mock("@private-stock/db", () => ({
    settingRepo: { get: () => stored },
    userRepo: { countUsers: () => 1 },
}));

vi.mock("../services/authService", () => ({ createUser: vi.fn() }));

const { hashDesktopKey, requireDesktop } = await import("./desktopAuth");

const KEY = "psd_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG";

const request = (key: string | null, from = "192.168.86.40"): Request =>
    new Request("https://nas.local/api/desktop/claim", {
        method: "POST",
        headers: {
            ...(key === null ? {} : { authorization: `Bearer ${key}` }),
            "x-forwarded-for": from,
        },
    });

beforeEach(() => {
    stored = hashDesktopKey(KEY);
    trustedProxyHops = 1;
    vi.stubEnv("NODE_ENV", "production");
});

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("the desktop helper's key", () => {
    it("lets the right key in from the local network", () => {
        expect(() => requireDesktop(request(KEY))).not.toThrow();
    });

    it("refuses no key, a wrong key and a key without its prefix", () => {
        expect(() => requireDesktop(request(null))).toThrow("Not a desktop helper key");
        expect(() => requireDesktop(request(`${KEY}x`))).toThrow("Not a desktop helper key");

        stored = hashDesktopKey("abcdefghijklmnopqrstuvwxyz");
        expect(() => requireDesktop(request("abcdefghijklmnopqrstuvwxyz"))).toThrow(
            "Not a desktop helper key"
        );
    });

    it("refuses everything until a key has been made", () => {
        stored = null;

        expect(() => requireDesktop(request(KEY))).toThrow("Not a desktop helper key");
    });

    it("refuses the right key from outside the house", () => {
        expect(() => requireDesktop(request(KEY, "203.0.113.9"))).toThrow("local network only");
    });

    it("refuses when no proxy vouches for the address", () => {
        trustedProxyHops = 0;

        expect(() => requireDesktop(request(KEY))).toThrow("local network only");
    });
});
