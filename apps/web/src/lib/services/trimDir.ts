import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";

/** Trimmed to this share of the cap, so a full cache is not swept again on every write. */
const LOW_WATER = 0.8;
const sweptAt = new Map<string, number>();

export interface TrimOptions {
    maxBytes: number;
    /** No sweep sooner than this after the last one of the same directory. */
    everyMs: number;
    /** A partial write older than this is one whose process died. */
    partialMs: number;
}

/**
 * Keeps a cache directory under its cap: oldest first by last use, which is the file's mtime, so
 * a cache touches what it serves. Partial writes end in `.part`.
 *
 * One `stat` at a time: a sweep is nobody's hurry, and all at once they would take every thread
 * the covers are read on (§20).
 */
export const trimDir = async (
    dir: string,
    { maxBytes, everyMs, partialMs }: TrimOptions
): Promise<void> => {
    const now = Date.now();

    if (now - (sweptAt.get(dir) ?? 0) < everyMs) return;

    sweptAt.set(dir, now);

    const kept: { file: string; size: number; mtimeMs: number }[] = [];

    for (const name of await readdir(dir).catch(() => [] as string[])) {
        const file = path.join(dir, name);
        const info = await stat(file).catch(() => null);

        if (!info?.isFile()) continue;

        if (!name.endsWith(".part")) kept.push({ file, size: info.size, mtimeMs: info.mtimeMs });
        else if (now - info.mtimeMs > partialMs) await rm(file, { force: true });
    }

    let total = kept.reduce((sum, { size }) => sum + size, 0);

    if (total <= maxBytes) return;

    for (const { file, size } of kept.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
        if (total <= maxBytes * LOW_WATER) break;

        await rm(file, { force: true });
        total -= size;
    }
};
