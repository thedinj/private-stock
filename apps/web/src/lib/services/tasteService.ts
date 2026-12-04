import { execFile } from "node:child_process";
import { mkdir, readdir, rename, rm, stat, utimes } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { assertSafeRelativePath, RateLimitError, ValidationError } from "@private-stock/core";
import {
    dataPaths,
    loadConfig,
    resolveFfmpeg,
    TASTE_TIMEOUT_MS,
    tasteArgs,
} from "@private-stock/core/server";

import type { AuthContext } from "../auth/withAuth";
import { TASTING_LENGTHS } from "../tasting/lengths";
import { resolveMediaFile, type ResolvedFile } from "./mediaService";

/**
 * A taste of a film as a file of its own, for a tasting on a TV (§14g, "On a TV").
 *
 * The Default Media Receiver plays a URL from a start time and has no out point -- it was told
 * one per queue item and played straight past it (tested 2026-12-04). So each taste is cut into
 * a short MP4 that ends where the taste does, and the TV's queue moves on by itself, phone asleep
 * or not.
 *
 * The third ffmpeg call inside a request (§13, after a captured frame and the hwaccel probe), and
 * bounded the same way: stream copy, never an encode -- a seek and a few megabytes copied -- with
 * a hard timeout and a ceiling on how many run at once.
 */

const execFileAsync = promisify(execFile);

export interface Taste {
    startMs: number;
    lengthMs: number;
}

/** The furthest into a film a taste may start: a day, far past anything in a library. */
const MAX_START_MS = 24 * 60 * 60 * 1000;

/**
 * `taste=<startMs>-<lengthMs>` from the stream route's address, or null when there is none.
 *
 * Starts are whole seconds and lengths the tasting's own, so the cache is keyed by a small set of
 * names rather than by whatever a caller cares to send.
 */
export const parseTaste = (value: string | null): Taste | null => {
    if (value === null) return null;

    const match = /^(\d{1,8})-(\d{1,5})$/.exec(value);
    const startMs = match ? Number(match[1]) : NaN;
    const lengthMs = match ? Number(match[2]) : NaN;

    if (
        !match ||
        startMs % 1000 !== 0 ||
        startMs > MAX_START_MS ||
        !TASTING_LENGTHS.some((seconds) => seconds * 1000 === lengthMs)
    ) {
        throw new ValidationError("Not a taste this server cuts");
    }

    return { startMs, lengthMs };
};

/**
 * Cuts at once. Two, as for frames: the TV asks for one taste and preloads the next, and a
 * second household member tasting on another TV is the most there will be. A wait rather than a
 * refusal, because a refusal is an item the TV gives up on -- but a short one.
 */
const MAX_CONCURRENT_CUTS = 2;
const MAX_WAITING_CUTS = 6;
let cutting = 0;
const waiting: Array<() => void> = [];

const inCutSlot = async <T>(work: () => Promise<T>): Promise<T> => {
    if (cutting >= MAX_CONCURRENT_CUTS) {
        if (waiting.length >= MAX_WAITING_CUTS) {
            throw new RateLimitError("Too many tastes being cut. Try again in a moment.", 2);
        }

        await new Promise<void>((resolve) => waiting.push(resolve));
    }

    cutting += 1;

    try {
        return await work();
    } finally {
        cutting -= 1;
        waiting.shift()?.();
    }
};

/**
 * How much the cache may hold. A taste is a few megabytes; a queue reaches sixty ahead (§11), so
 * this is several queues' worth, and nothing here is worth keeping longer than an evening.
 */
const CACHE_BYTES = 512 * 1024 * 1024;
/** Trimmed to this share of the cap, so a full cache is not swept again on every cut. */
const CACHE_LOW_WATER = 0.8;
const SWEEP_EVERY_MS = 60_000;
let sweptAt = 0;

/** Oldest first by last use (a hit touches its file), until the cache is under the low water. */
const sweep = async (dir: string) => {
    const now = Date.now();

    if (now - sweptAt < SWEEP_EVERY_MS) return;

    sweptAt = now;

    const names = await readdir(dir).catch(() => [] as string[]);
    const files = (
        await Promise.all(
            names.map(async (name) => {
                const info = await stat(path.join(dir, name)).catch(() => null);

                return info?.isFile() ? { name, size: info.size, mtimeMs: info.mtimeMs } : null;
            })
        )
    ).filter((file) => file !== null);

    // A partial write older than a cut can take is one whose process died.
    const stale = files.filter(
        (file) => file.name.endsWith(".part") && now - file.mtimeMs > TASTE_TIMEOUT_MS * 2
    );
    const kept = files.filter((file) => !file.name.endsWith(".part"));
    let total = kept.reduce((sum, file) => sum + file.size, 0);
    const victims = [...stale];

    if (total > CACHE_BYTES) {
        for (const file of kept.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
            if (total <= CACHE_BYTES * CACHE_LOW_WATER) break;

            victims.push(file);
            total -= file.size;
        }
    }

    await Promise.all(victims.map((file) => rm(path.join(dir, file.name), { force: true })));
};

/** The same request for the same taste, while it is being cut, waits on the one cut. */
const inFlight = new Map<string, Promise<void>>();

const asServed = (source: ResolvedFile, name: string, absolutePath: string, size: number) => ({
    absolutePath,
    sizeBytes: size,
    mtimeMs: source.mtimeMs,
    relPath: name,
    kind: "video" as const,
    container: "mp4",
    codec: source.codec,
    // Not the original's bytes, and its validators must not say they are.
    isVariant: true,
    segments: false,
});

/**
 * The file for one taste of an item, cut now if it is not in the cache.
 *
 * Cut from whatever this item is cast as (`requireCastReady`): the original when it plays on a
 * TV, its web-safe rendition when that is what the TV is given. The cache name carries the
 * source's size and mtime, so a re-encoded or replaced file is cut again rather than served
 * stale.
 */
export const tasteFile = async (
    mediaId: string,
    auth: AuthContext,
    taste: Taste
): Promise<ResolvedFile> => {
    const source = await resolveMediaFile(mediaId, auth, { requireCastReady: true });

    if (source.kind !== "video") {
        throw new ValidationError("Only a film can be tasted on a TV");
    }

    const identity = `${source.isVariant ? "v" : "o"}${source.sizeBytes.toString(36)}${Math.floor(
        source.mtimeMs
    ).toString(36)}`;
    const name = `${mediaId}-${identity}-${taste.startMs}-${taste.lengthMs}.mp4`;
    const dir = dataPaths(loadConfig()).tastes;
    const absolutePath = path.resolve(dir, assertSafeRelativePath(name));

    // `mediaId` comes from the address: nothing in it may put the file anywhere else.
    if (path.dirname(absolutePath) !== path.resolve(dir)) {
        throw new ValidationError("Refusing to write outside the expected directory");
    }

    const cached = await stat(absolutePath).catch(() => null);

    if (cached && cached.size > 0) {
        // A hit is a use: the sweep takes the least recently used first.
        const now = new Date();

        await utimes(absolutePath, now, now).catch(() => undefined);

        return asServed(source, name, absolutePath, cached.size);
    }

    let cut = inFlight.get(name);

    if (!cut) {
        cut = inCutSlot(async () => {
            await mkdir(dir, { recursive: true });

            const partial = `${absolutePath}.${process.pid}.${Date.now()}.part`;

            try {
                await execFileAsync(
                    await resolveFfmpeg(),
                    tasteArgs(source.absolutePath, partial, {
                        startMs: taste.startMs,
                        lengthMs: taste.lengthMs,
                        codec: source.codec,
                    }),
                    { timeout: TASTE_TIMEOUT_MS, maxBuffer: 1024 * 1024 }
                );

                const written = await stat(partial).catch(() => null);

                if (!written || written.size === 0) {
                    throw new ValidationError("There is nothing to taste at that position");
                }

                await rename(partial, absolutePath);
            } catch (error) {
                await rm(partial, { force: true });

                throw error instanceof ValidationError
                    ? error
                    : new ValidationError("Could not cut a taste of this film");
            }

            void sweep(dir).catch(() => undefined);
        }).finally(() => inFlight.delete(name));

        inFlight.set(name, cut);
    }

    await cut;

    const written = await stat(absolutePath);

    return asServed(source, name, absolutePath, written.size);
};
