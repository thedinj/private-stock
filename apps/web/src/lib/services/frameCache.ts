import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import path from "node:path";

import { ValidationError, assertSafeRelativePath } from "@private-stock/core";
import { dataPaths, loadConfig } from "@private-stock/core/server";

import { trimDir } from "./trimDir";

/**
 * Frames already read from originals, and which frame a tile was found to be, kept on disk (§9
 * "Frames are kept").
 *
 * Finding a face's frame is several seeks into a file on a slow disk, 1.8 s as a rule and 8.5 s at
 * worst (measured on the NAS, 2026-12-26), and a tag's page asks for up to three. Kept here, that
 * is paid once for everybody rather than again on each reload and device.
 *
 * A name starts with its item's id, by which the orphan sweep removes a purged item's, and carries
 * the original's size and mtime, so a replaced file is read again.
 */

/** Several thousand frames, at about 100 KB each. */
const MAX_BYTES = 512 * 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The same frame, asked for again while it is looked for or read, waits on the one answer. */
const inFlight = new Map<string, Promise<Buffer>>();

export const frameName = (
    mediaId: string,
    original: { sizeBytes: number | null; fileMtime: string | number | null },
    what: string
): string => {
    const identity = `${original.sizeBytes ?? 0}-${original.fileMtime ?? 0}`;

    return `${mediaId}-${identity}-${what}`.replace(/[^A-Za-z0-9._-]/g, "_");
};

const save = async (dir: string, file: string, bytes: Buffer): Promise<void> => {
    const partial = `${file}.${randomUUID()}.part`;

    try {
        await mkdir(dir, { recursive: true });
        await writeFile(partial, bytes);
        await rename(partial, file);
    } catch (error) {
        // The answer is in hand; a full or read-only disk only means finding it again.
        console.warn("Could not keep a frame", error);
        await rm(partial, { force: true }).catch(() => undefined);
    }

    void trimDir(dir, { maxBytes: MAX_BYTES, everyMs: DAY_MS, partialMs: 60_000 }).catch(
        () => undefined
    );
};

const findOrRead = async (
    dir: string,
    file: string,
    read: () => Promise<Buffer>
): Promise<Buffer> => {
    const kept = await readFile(file).catch(() => null);

    if (kept && kept.length > 0) {
        // A hit is a use, noted once a day: the trim takes the least recently used first.
        void stat(file)
            .then(async ({ mtimeMs }) => {
                if (Date.now() - mtimeMs > DAY_MS) await utimes(file, new Date(), new Date());
            })
            .catch(() => undefined);

        return kept;
    }

    const bytes = await read();

    await save(dir, file, bytes);

    return bytes;
};

/**
 * What is kept under this name, or what `read` makes, kept for next time. The caller has already
 * decided that the viewer may see the item: this holds answers, not permission.
 */
export const keptFrame = async (name: string, read: () => Promise<Buffer>): Promise<Buffer> => {
    const dir = dataPaths(loadConfig()).frames;
    const file = path.resolve(dir, assertSafeRelativePath(name));

    if (path.dirname(file) !== path.resolve(dir)) {
        throw new ValidationError("Refusing to write outside the expected directory");
    }

    let answer = inFlight.get(name);

    if (!answer) {
        answer = findOrRead(dir, file, read).finally(() => inFlight.delete(name));
        inFlight.set(name, answer);
    }

    return answer;
};
