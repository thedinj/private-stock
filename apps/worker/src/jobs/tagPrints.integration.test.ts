import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { resolveFfmpeg } from "@private-stock/core/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** Reading prints ahead with ffmpeg itself (§6 "Prints are read ahead"). */

const dir = mkdtempSync(path.join(tmpdir(), "ps-tagprints-real-"));
const video = path.join(dir, "video.mp4");

interface Row {
    foundAtMs: number;
    atMs: number;
    relPath: string | null;
}

const rows: Row[] = [];
const clip = (atMs: number) => ({ mediaId: "media-0001", atMs, fileId: "f", size: 1, mtime: 1 });

vi.mock("@private-stock/db", () => ({
    db: {},
    artifactRepo: {},
    faceRepo: {},
    tagPictureRepo: {},
    settingRepo: { get: () => undefined, set: () => undefined },
    printFrameRepo: {
        stale: () => [],
        clipsOwed: () => [clip(1_000), clip(60_000)],
        performersWithFaces: () => [],
        upsert: (row: Row) => rows.push(row),
    },
}));
vi.mock("@private-stock/core/server", async (original) => ({
    ...(await original<typeof import("@private-stock/core/server")>()),
    loadConfig: () => ({ dataDir: dir }),
}));
vi.mock("../media/sourcePath.js", () => ({ resolveSource: () => ({ absolutePath: video }) }));
vi.mock("../queue.js", () => ({ enqueue: vi.fn() }));

const { runTagPrints } = await import("./tagPrints.js");

beforeAll(async () => {
    execFileSync(await resolveFfmpeg(), [
        ...["-v", "error", "-f", "lavfi", "-i", "testsrc=size=640x360:rate=10:duration=3"],
        ...["-pix_fmt", "yuv420p", video],
    ]);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("reading prints ahead", () => {
    it("writes the frame, and remembers a moment past the end as unreadable", async () => {
        await runTagPrints();

        expect(rows).toMatchObject([
            { foundAtMs: 1_000, relPath: "prints/me/media-0001-clip-1000.webp" },
            { foundAtMs: 60_000, relPath: null },
        ]);
        expect(statSync(path.join(dir, rows[0]!.relPath!)).size).toBeGreaterThan(0);
    });
});
