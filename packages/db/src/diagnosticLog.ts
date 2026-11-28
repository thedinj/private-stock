import { createWriteStream, mkdirSync, renameSync, statSync, type WriteStream } from "node:fs";
import path from "node:path";
import { isMainThread } from "node:worker_threads";

/**
 * Where the diagnostic lines (`[slow]`, `[stall]`, `[loop]`, `[sql]`) go, besides the console
 * (§20).
 *
 * The console alone lost them: every deploy recreates the container, and `docker logs` goes with
 * it, so the record of a slow evening never outlived the next ship. With
 * `PRIVATE_STOCK_DIAG_LOG_DIR` set, each line is also appended to `<dir>/<process>.log`, where
 * the process is `PRIVATE_STOCK_PROCESS` (`web` or `worker`, set by the entrypoint). The file is
 * rotated once at 10 MB to `<process>.log.1`, so the most it holds is two of them.
 *
 * Asynchronous on purpose. A write stream queues the line and returns, so a slow disk delays the
 * log rather than the request being logged — a diagnostic for a stalled server must not be able
 * to stall one. Reader threads (`readPool.ts`) write to the console only: two streams appending
 * to one file from separate threads is the one arrangement here that could tear a line.
 */

const ROTATE_AT_BYTES = 10 * 1024 * 1024;

const processName = (): string => process.env.PRIVATE_STOCK_PROCESS ?? "app";

interface DiagState {
    stream: WriteStream | null;
    written: number;
    disabled: boolean;
}

/*
 * On `globalThis`, because Next bundles this package more than once into one process (the
 * instrumentation hook and the route chunks), and two streams appending to one file are what the
 * reader-thread rule above exists to avoid.
 */
const holder = globalThis as unknown as { privateStockDiagLog?: DiagState };
const state: DiagState = (holder.privateStockDiagLog ??= {
    stream: null,
    written: 0,
    disabled: false,
});

const target = (): string | null => {
    const dir = process.env.PRIVATE_STOCK_DIAG_LOG_DIR;

    return dir && isMainThread ? path.join(dir, `${processName()}.log`) : null;
};

const disable = (reason: string): void => {
    state.disabled = true;
    state.stream = null;
    console.warn(`[diag] log file disabled: ${reason}`);
};

const open = (file: string): WriteStream | null => {
    try {
        mkdirSync(path.dirname(file), { recursive: true });

        // Appending to what the last process left, so the size starts from the file's.
        try {
            state.written = statSync(file).size;
        } catch {
            state.written = 0;
        }

        const opened = createWriteStream(file, { flags: "a" });

        // A full disk or a permission problem turns the file off, and only the file.
        opened.on("error", (error) => disable(error.message));

        return opened;
    } catch (error) {
        disable(error instanceof Error ? error.message : String(error));

        return null;
    }
};

const toFile = (line: string): void => {
    if (state.disabled) return;

    const file = target();

    if (!file) return;

    if (state.stream && state.written >= ROTATE_AT_BYTES) {
        state.stream.end();
        state.stream = null;

        try {
            renameSync(file, `${file}.1`);
        } catch {
            // Rotation failing leaves one growing file, which is better than no log.
        }
    }

    state.stream ??= open(file);

    if (!state.stream) return;

    const entry = `${new Date().toISOString()} ${line}
`;
    state.written += Buffer.byteLength(entry);
    state.stream.write(entry);
};

/** One diagnostic line: to the console as before, and to the log file when one is configured. */
export const writeDiagnostic = (line: string): void => {
    console.warn(line);
    toFile(line);
};
