import { mkdtemp, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let dir: string;

vi.mock("@private-stock/core/server", () => ({
    loadConfig: () => ({}),
    dataPaths: () => ({ frames: dir }),
}));

const { frameName, keptFrame } = await import("./frameCache");
const { trimDir } = await import("./trimDir");

beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "private-stock-frames-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe("keptFrame", () => {
    it("reads once, however many ask at once or later", async () => {
        const read = vi.fn(async () => Buffer.from("frame"));

        await Promise.all([keptFrame("a.webp", read), keptFrame("a.webp", read)]);
        expect(await readdir(dir)).toEqual(["a.webp"]);

        expect((await keptFrame("a.webp", read)).toString()).toBe("frame");
        expect(read).toHaveBeenCalledTimes(1);
    });

    it("keeps nothing of a read that failed", async () => {
        await expect(keptFrame("b.webp", () => Promise.reject(new Error("no")))).rejects.toThrow();

        expect((await keptFrame("b.webp", async () => Buffer.from("yes"))).toString()).toBe("yes");
        expect(await readdir(dir)).toEqual(["b.webp"]);
    });

    it("names a frame by its item and its file, and nothing that could leave the directory", () => {
        const file = { sizeBytes: 10, fileMtime: "2026-01-01 00:00:00" };

        expect(frameName("id", file, "5.webp")).toMatch(/^id-10-/);
        expect(frameName("id", file, "5.webp")).not.toBe(
            frameName("id", { ...file, sizeBytes: 11 }, "5.webp")
        );
        expect(frameName("../../x", file, "5.webp")).not.toContain("/");
    });
});

describe("trimDir", () => {
    it("removes the least recently used until under the cap, and abandoned writes", async () => {
        for (const [name, age] of [
            ["old", 300],
            ["middle", 200],
            ["new", 100],
            ["dead.part", 300],
        ] as const) {
            await writeFile(path.join(dir, name), Buffer.alloc(100));
            const at = new Date(Date.now() - age * 1000);
            await utimes(path.join(dir, name), at, at);
        }

        await trimDir(dir, { maxBytes: 250, everyMs: 1000, partialMs: 1000 });

        expect((await readdir(dir)).sort()).toEqual(["middle", "new"]);
    });
});
