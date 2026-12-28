import { statSync } from "node:fs";
import { open } from "node:fs/promises";
import { setImmediate as nextTurn } from "node:timers/promises";

/**
 * One of the worker's append-only logs, held in memory to be searched (§5e): a look's
 * representatives (`lookIndex`) and the bodies of a pose (`poseIndex`).
 *
 * The web process cannot open thirteen thousand small files a search, so the worker appends each
 * item's to one log as well, and this reads that.
 *
 * **Kept current by reading only what was appended.** The byte offset of the last complete record
 * read is remembered, and each use reads from there to the end. A record the worker is halfway
 * through writing is left for the next read, which starts at it. The last record for an item wins,
 * replacing its entry in place, so an item read again keeps its position and a ranking taken
 * earlier stays valid. A log that is shorter than the offset, or is a different file, has been
 * replaced, and is read again from the start.
 *
 * **Let go** after `IDLE_MS` without a search or anybody on the site (`keep`), because it is page
 * cache the database could be using (§20), and reading it back costs a second or so of disk.
 *
 * **Read back a chunk at a turn**: read whole and decoded in one go the looks were ~0.8 s of every
 * request on the NAS waiting, the first look after a quiet half hour (2026-12-01).
 */

/** How long an index is kept with nobody asking for it. */
const IDLE_MS = 30 * 60_000;

/**
 * How much of the log is read at once. A first read of the whole log in one buffer would be a
 * second copy of the index alive while the first is built, which glibc keeps once freed (§5e
 * "Memory"). It must be larger than any one record, or the read could not get past it.
 */
const CHUNK_BYTES = 8 * 1024 * 1024;

interface LoadedIndex<Entry> {
    entries: Entry[];
    positions: Map<string, number>;
    /** Where the next read of the log starts: just past the last complete record. */
    offset: number;
    /** The log file's identity when it was opened, so a replaced log is noticed. */
    ino: number;
    /** Rises with every change, so a ranking can tell it was taken from an older index. */
    version: number;
}

export const createLogIndex = <Entry extends { mediaId: string }>(
    /** Every complete record in these bytes, and how many bytes they took. */
    decode: (bytes: Uint8Array) => { entries: Entry[]; length: number },
    chunkBytes = CHUNK_BYTES
): {
    /**
     * The index as the log stands now, read back a chunk at a turn if it has to be; cheap when
     * nothing has changed, one `stat`. One read at a time, shared by whoever asks meanwhile.
     */
    ready: (logPath: string) => Promise<LoadedIndex<Entry>>;
    /** Somebody is on the site: an index already in memory stays there (`markActive`). */
    keep: () => void;
} => {
    let index: LoadedIndex<Entry> | null = null;
    let idleTimer: NodeJS.Timeout | null = null;
    let versions = 0;
    let readying: Promise<LoadedIndex<Entry>> | null = null;

    const emptyIndex = (ino: number): LoadedIndex<Entry> => ({
        entries: [],
        positions: new Map(),
        offset: 0,
        ino,
        version: ++versions,
    });

    const apply = (loaded: LoadedIndex<Entry>, bytes: Uint8Array): void => {
        const { entries, length } = decode(bytes);

        for (const entry of entries) {
            const position = loaded.positions.get(entry.mediaId);

            if (position === undefined) {
                loaded.positions.set(entry.mediaId, loaded.entries.length);
                loaded.entries.push(entry);
            } else {
                loaded.entries[position] = entry;
            }
        }

        loaded.offset += length;

        if (entries.length > 0) {
            loaded.version = ++versions;
        }
    };

    const armIdleTimer = (): void => {
        if (idleTimer) {
            clearTimeout(idleTimer);
        }

        idleTimer = setTimeout(() => {
            index = null;
        }, IDLE_MS);
        idleTimer.unref();
    };

    /** The index, if it is in memory and nothing has been appended to the log since. */
    const upToDate = (logPath: string): LoadedIndex<Entry> | null => {
        // The common case, a log nobody has appended to since, without opening it.
        if (index !== null && index.offset > 0) {
            try {
                const { size, ino } = statSync(logPath);

                if (size === index.offset && ino === index.ino) {
                    return index;
                }
            } catch {
                // Gone: fall through, and the read finds nothing.
            }
        }

        return null;
    };

    /**
     * Read whatever has been appended to the log since the last read, a chunk at a turn, so a
     * long read lets the process serve in between.
     *
     * A chunk read while the index was let go or replaced is dropped and the read goes on from
     * where the index is now: applied late, an older record would overwrite a newer one.
     */
    const catchUpInSteps = async (logPath: string): Promise<LoadedIndex<Entry>> => {
        let handle;

        try {
            handle = await open(logPath, "r");
        } catch {
            // Nothing has been written: the stage is off, or has not run yet.
            index = emptyIndex(0);

            return index;
        }

        try {
            const { size, ino } = await handle.stat();

            if (index === null || index.ino !== ino || size < index.offset) {
                index = emptyIndex(ino);
            }

            const loading = index;
            const chunk = new Uint8Array(Math.min(chunkBytes, Math.max(0, size - loading.offset)));

            while (loading.offset < size && index === loading) {
                const before = loading.offset;
                const { bytesRead } = await handle.read(
                    chunk,
                    0,
                    Math.min(chunk.length, size - before),
                    before
                );

                if (index !== loading || loading.offset !== before) continue;

                apply(loading, chunk.subarray(0, bytesRead));

                // Nothing whole in a full chunk would be a record larger than a chunk, which the
                // format cannot produce; stop rather than spin, and read the rest next time.
                if (loading.offset === before) break;

                await nextTurn();
            }

            return index;
        } finally {
            await handle.close();
        }
    };

    return {
        keep: () => {
            if (index !== null) armIdleTimer();
        },
        ready: async (logPath) => {
            armIdleTimer();

            const current = upToDate(logPath);

            if (current !== null) return current;

            readying ??= catchUpInSteps(logPath).finally(() => {
                readying = null;
            });

            return readying;
        },
    };
};
