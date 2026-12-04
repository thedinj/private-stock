import { execFile } from "node:child_process";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { promisify } from "node:util";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { resolveFfmpeg, resolveFfprobe, tasteArgs } from "@private-stock/core/server";

const execFileAsync = promisify(execFile);

/**
 * A taste cut for a TV (§14g, "On a TV"), against real ffmpeg.
 *
 * The unit test proves the argument order. This proves what only a real file can: that a stream
 * copy from the middle of an MP4 and of an MPEG-TS comes out as an MP4 of about the taste's
 * length, with its picture and its sound -- which is what makes the TV's queue move on.
 */

let workDir: string;

const makeSource = async (name: string, audio: string, format: string) => {
    await execFileAsync(await resolveFfmpeg(), [
        "-v",
        "error",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=s=320x180:r=25:d=40",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=40",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        // A keyframe every three seconds, so the cut has to land on one before its start.
        "-g",
        "75",
        "-c:a",
        audio,
        "-f",
        format,
        path.join(workDir, name),
    ]);
};

const probe = async (file: string) => {
    const { stdout } = await execFileAsync(await resolveFfprobe(), [
        "-v",
        "error",
        "-show_entries",
        "format=duration,format_name:stream=codec_type",
        "-of",
        "json",
        file,
    ]);
    const parsed = JSON.parse(stdout) as {
        format: { duration: string; format_name: string };
        streams: Array<{ codec_type: string }>;
    };

    return {
        durationS: Number(parsed.format.duration),
        format: parsed.format.format_name,
        kinds: parsed.streams.map((s) => s.codec_type).sort(),
    };
};

beforeAll(async () => {
    workDir = await mkdtemp(path.join(tmpdir(), "private-stock-tastes-"));
    await makeSource("film.mp4", "aac", "mp4");
    // The library's MPEG-TS: MP3 sound, which MP4 carries as it is.
    await makeSource("show.ts", "libmp3lame", "mpegts");
}, 120_000);

afterAll(async () => {
    await rm(workDir, { recursive: true, force: true });
});

describe("tasteArgs against ffmpeg", () => {
    it.each(["film.mp4", "show.ts"])("cuts ten seconds of %s into an MP4", async (source) => {
        const out = path.join(workDir, `${source}.taste.mp4`);

        await execFileAsync(
            await resolveFfmpeg(),
            tasteArgs(path.join(workDir, source), out, {
                startMs: 20_000,
                lengthMs: 10_000,
                codec: "h264",
            })
        );

        const result = await probe(out);

        expect((await stat(out)).size).toBeGreaterThan(0);
        expect(result.format).toContain("mp4");
        expect(result.kinds).toEqual(["audio", "video"]);
        // From the keyframe at or before 20 s: ten seconds, and up to one keyframe gap more.
        expect(result.durationS).toBeGreaterThan(9.5);
        expect(result.durationS).toBeLessThan(13.5);
    });
});
